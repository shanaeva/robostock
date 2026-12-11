import type { Prisma } from '../../generated/prisma/client.js';
import type { Assignment, PhaseChange } from './engine/deliveries.js';
import type { DeliveryTask } from './engine/robot-state.js';

type EventInput = Omit<
  Prisma.SimulationEventCreateManyInput,
  'simulationRunId' | 'tick'
>;

type DeliveryChange = PhaseChange & { task: DeliveryTask };

const isLoaded = (change: PhaseChange): change is DeliveryChange =>
  change.task !== null && change.robot.phase === 'LOADING';

const isDelivered = (change: PhaseChange): change is DeliveryChange =>
  change.task !== null && change.robot.phase === 'UNLOADING';

export function loadQueuedTasks(
  tx: Prisma.TransactionClient,
  warehouseId: string,
): Promise<DeliveryTask[]> {
  return tx.$queryRaw<DeliveryTask[]>`
    SELECT
      id,
      json_build_object('x', "pickupX", 'y', "pickupY") AS pickup,
      json_build_object('x', "dropoffX", 'y', "dropoffY") AS dropoff
    FROM transport_tasks
    WHERE "warehouseId" = ${warehouseId}::uuid AND status = 'QUEUED'
    ORDER BY "createdAt", id
  `;
}

export async function saveAssignments(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  tick: number,
  assignments: readonly Assignment[],
): Promise<void> {
  if (assignments.length === 0) {
    return;
  }
  const changes = JSON.stringify(
    assignments.map(({ robot, task: { id, pickup } }) => ({
      robotId: robot.id,
      taskId: id,
      ...pickup,
    })),
  );
  await tx.$executeRaw`
    UPDATE transport_tasks AS task
    SET status = 'IN_PROGRESS', "assignedRobotId" = change."robotId"
    FROM jsonb_to_recordset(${changes}::jsonb)
      AS change("robotId" uuid, "taskId" uuid)
    WHERE task.id = change."taskId"
  `;
  await tx.$executeRaw`
    UPDATE robot_runtime_states AS state
    SET
      phase = 'TO_PICKUP',
      "targetX" = change.x,
      "targetY" = change.y,
      mode = 'ACTIVE',
      "waitReason" = NULL,
      "waitingSinceTick" = NULL,
      "updatedTick" = ${tick}
    FROM jsonb_to_recordset(${changes}::jsonb)
      AS change("robotId" uuid, x integer, y integer)
    WHERE state."simulationRunId" = ${simulationRunId}::uuid
      AND state."robotId" = change."robotId"
  `;
  await tx.route.updateMany({
    where: {
      simulationRunId,
      robotId: { in: assignments.map(({ robot }) => robot.id) },
      status: 'ACTIVE',
    },
    data: { status: 'REPLACED' },
  });
  await tx.taskAssignment.createMany({
    data: assignments.map(({ robot, task }) => ({
      simulationRunId,
      robotId: robot.id,
      taskId: task.id,
      assignedTick: tick,
    })),
  });
}

async function saveCompletedTasks(
  tx: Prisma.TransactionClient,
  delivered: readonly DeliveryChange[],
): Promise<void> {
  const finishedAt = new Date();
  const taskIds = delivered.map(({ task }) => task.id);

  await tx.robot.updateMany({
    where: { id: { in: delivered.map(({ robot }) => robot.id) } },
    data: { carriedTaskId: null },
  });
  await tx.transportTask.updateMany({
    where: { id: { in: taskIds } },
    data: {
      status: 'COMPLETED',
      assignedRobotId: null,
      completedAt: finishedAt,
    },
  });
  await tx.taskAssignment.updateMany({
    where: { taskId: { in: taskIds }, status: 'ACTIVE' },
    data: { status: 'COMPLETED', finishedAt },
  });
  await tx.alert.updateMany({
    where: { taskId: { in: taskIds }, status: 'OPEN' },
    data: { status: 'RESOLVED', resolvedAt: finishedAt },
  });
}

export async function savePhaseChanges(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  tick: number,
  phaseChanges: readonly PhaseChange[],
): Promise<void> {
  if (phaseChanges.length === 0) {
    return;
  }
  const changes = JSON.stringify(
    phaseChanges.map(({ robot, phase, target }) => ({
      robotId: robot.id,
      phase,
      targetX: target?.x,
      targetY: target?.y,
    })),
  );
  await tx.$executeRaw`
    UPDATE robot_runtime_states AS state
    SET
      phase = change.phase,
      "targetX" = change."targetX",
      "targetY" = change."targetY",
      mode = CASE
        WHEN change.phase IN ('IDLE', 'PARKED') THEN 'ACTIVE'
        ELSE state.mode
      END,
      "waitReason" = CASE
        WHEN change.phase NOT IN ('IDLE', 'PARKED') THEN state."waitReason"
      END,
      "waitingSinceTick" = CASE
        WHEN change.phase NOT IN ('IDLE', 'PARKED')
        THEN state."waitingSinceTick"
      END,
      "updatedTick" = ${tick}
    FROM jsonb_to_recordset(${changes}::jsonb) AS change(
      "robotId" uuid,
      phase "RobotPhase",
      "targetX" integer,
      "targetY" integer
    )
    WHERE state."simulationRunId" = ${simulationRunId}::uuid
      AND state."robotId" = change."robotId"
  `;

  for (const { robot, task } of phaseChanges.filter(isLoaded)) {
    await tx.robot.update({
      where: { id: robot.id },
      data: { carriedTaskId: task.id },
    });
  }
  const delivered = phaseChanges.filter(isDelivered);

  if (delivered.length > 0) {
    await saveCompletedTasks(tx, delivered);
  }
}

export function toAssignmentEvents({ robot, task }: Assignment): EventInput[] {
  const subject = { robotId: robot.id, taskId: task.id };

  return [
    { ...subject, eventType: 'TASK_ASSIGNED' },
    {
      ...subject,
      eventType: 'ROBOT_PHASE_CHANGED',
      payload: { from: robot.phase, to: 'TO_PICKUP' },
    },
  ];
}

export function toPhaseEvents(change: PhaseChange): EventInput[] {
  const { robot, task, phase, position } = change;
  const subject = { robotId: robot.id, taskId: task?.id ?? null };
  const payload = { position: { ...position } };
  const events: EventInput[] = [];

  if (phase !== robot.phase) {
    events.push({
      ...subject,
      eventType: 'ROBOT_PHASE_CHANGED',
      payload: { from: robot.phase, to: phase },
    });
  }

  if (isLoaded(change)) {
    events.unshift({ ...subject, eventType: 'ROBOT_LOADED', payload });
  }

  if (isDelivered(change)) {
    events.unshift(
      { ...subject, eventType: 'ROBOT_UNLOADED', payload },
      { ...subject, eventType: 'TASK_COMPLETED' },
    );
  }

  return events;
}
