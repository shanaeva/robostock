import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AlertSeverity } from '../../generated/prisma/enums.js';
import { Grid, isSameCell, type Cell } from './engine/grid.js';
import type { EngineRobot, Traveller } from './engine/robot-state.js';
import type { RobotOutcome, TrafficAlert } from './engine/simulation-engine.js';

interface AlertTemplate {
  severity: AlertSeverity;
  describe: (robot: Traveller) => string;
}

const ALERT_TEMPLATES: Readonly<Record<TrafficAlert, AlertTemplate>> = {
  UNREACHABLE_TARGET: {
    severity: 'CRITICAL',
    describe: ({ name, target: { x, y } }) =>
      `Робот «${name}» не может добраться до клетки (${String(x)}, ${String(y)}): пути нет.`,
  },
  DEADLOCK: {
    severity: 'CRITICAL',
    describe: ({ name }) =>
      `Робот «${name}» и другой робот перекрыли друг другу путь.`,
  },
  BLOCKED_BY_FAULTY_ROBOT: {
    severity: 'WARNING',
    describe: ({ name }) =>
      `Путь робота «${name}» перекрыт неисправным роботом.`,
  },
  STARVATION: {
    severity: 'WARNING',
    describe: ({ name }) =>
      `Робот «${name}» слишком долго ждёт свободной клетки.`,
  },
};

const hasMoved = ({ robot, position }: RobotOutcome): boolean =>
  !isSameCell(robot.position, position);

const hasArrived = ({ robot, position }: RobotOutcome): boolean =>
  isSameCell(robot.target, position);

const hasChanged = (outcome: RobotOutcome): boolean =>
  hasMoved(outcome) ||
  outcome.mode !== outcome.robot.mode ||
  outcome.waitReason !== outcome.robot.waitReason;

const hasStartedWaiting = ({ robot, mode }: RobotOutcome): boolean =>
  robot.mode !== 'WAITING' && mode === 'WAITING';

const hasStoppedWaiting = ({ robot, mode }: RobotOutcome): boolean =>
  robot.mode === 'WAITING' && mode !== 'WAITING';

const toIds = (outcomes: readonly RobotOutcome[]): string[] =>
  outcomes.map(({ robot }) => robot.id);

export async function loadGrid(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  { width, height }: { width: number; height: number },
): Promise<Grid> {
  const blockedCells = await tx.$queryRaw<Cell[]>`
    SELECT x, y FROM obstacles WHERE "warehouseId" = ${warehouseId}::uuid
    UNION ALL
    SELECT x, y FROM stations WHERE "warehouseId" = ${warehouseId}::uuid
    UNION ALL
    SELECT x, y FROM platforms WHERE "warehouseId" = ${warehouseId}::uuid
  `;

  return new Grid(width, height, blockedCells);
}

export function loadRobots(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
): Promise<EngineRobot[]> {
  return tx.$queryRaw<EngineRobot[]>`
    SELECT
      robot.id,
      robot.name,
      json_build_object('x', state.x, 'y', state.y) AS position,
      CASE WHEN state."targetX" IS NOT NULL THEN
        json_build_object('x', state."targetX", 'y', state."targetY")
      END AS target,
      CASE WHEN step.id IS NOT NULL THEN
        json_build_object('x', step.x, 'y', step.y)
      END AS "nextStep",
      state.phase,
      state.mode,
      state."waitReason",
      state."waitingSinceTick"::float8 AS "waitingSinceTick"
    FROM robot_runtime_states AS state
    JOIN robots AS robot ON robot.id = state."robotId"
    LEFT JOIN routes AS route
      ON route."simulationRunId" = state."simulationRunId"
      AND route."robotId" = state."robotId"
      AND route.status = 'ACTIVE'
      AND route."targetX" = state."targetX"
      AND route."targetY" = state."targetY"
    LEFT JOIN route_steps AS step
      ON step."routeId" = route.id
      AND step."stepNumber" = route."currentStep" + 1
    WHERE state."simulationRunId" = ${simulationRunId}::uuid
  `;
}

async function saveRobots(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  tick: number,
  outcomes: readonly RobotOutcome[],
): Promise<void> {
  const changes = outcomes
    .filter(hasChanged)
    .map(({ robot, position, mode, waitReason, waitingSinceTick }) => ({
      robotId: robot.id,
      ...position,
      mode,
      waitReason,
      waitingSinceTick,
    }));

  if (changes.length === 0) {
    return;
  }

  await tx.$executeRaw`
    UPDATE robot_runtime_states AS state
    SET
      x = change.x,
      y = change.y,
      mode = change.mode,
      "waitReason" = change."waitReason",
      "waitingSinceTick" = change."waitingSinceTick",
      "updatedTick" = ${tick}
    FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) AS change(
      "robotId" uuid,
      x integer,
      y integer,
      mode "RobotMode",
      "waitReason" "RobotWaitReason",
      "waitingSinceTick" bigint
    )
    WHERE state."simulationRunId" = ${simulationRunId}::uuid
      AND state."robotId" = change."robotId"
  `;
}

async function createRoutes(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  tick: number,
  outcomes: readonly RobotOutcome[],
): Promise<void> {
  const routes = outcomes.flatMap(({ robot, newPath }) =>
    newPath
      ? [{ id: randomUUID(), robot, cells: [robot.position, ...newPath] }]
      : [],
  );

  if (routes.length === 0) {
    return;
  }
  const robotId = { in: routes.map(({ robot }) => robot.id) };
  await tx.route.updateMany({
    where: { simulationRunId, robotId, status: 'ACTIVE' },
    data: { status: 'REPLACED' },
  });
  const assignments = await tx.taskAssignment.findMany({
    where: { simulationRunId, robotId, status: 'ACTIVE' },
    select: { id: true, robotId: true },
  });
  const assignmentIds = new Map(
    assignments.map((assignment) => [assignment.robotId, assignment.id]),
  );
  await tx.route.createMany({
    data: routes.map(({ id, robot }) => ({
      id,
      simulationRunId,
      robotId: robot.id,
      assignmentId: assignmentIds.get(robot.id) ?? null,
      targetX: robot.target.x,
      targetY: robot.target.y,
      algorithm: 'BFS',
      createdTick: tick,
    })),
  });
  await tx.routeStep.createMany({
    data: routes.flatMap(({ id, cells }) =>
      cells.map(({ x, y }, stepNumber) => ({ routeId: id, stepNumber, x, y })),
    ),
  });
}

async function advanceRoutes(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  outcomes: readonly RobotOutcome[],
): Promise<void> {
  const movedIds = toIds(outcomes.filter(hasMoved));
  const arrivedIds = toIds(outcomes.filter(hasArrived));

  if (movedIds.length > 0) {
    await tx.route.updateMany({
      where: { simulationRunId, robotId: { in: movedIds }, status: 'ACTIVE' },
      data: { currentStep: { increment: 1 } },
    });
  }

  if (arrivedIds.length > 0) {
    await tx.route.updateMany({
      where: { simulationRunId, robotId: { in: arrivedIds }, status: 'ACTIVE' },
      data: { status: 'COMPLETED' },
    });
  }
}

async function saveAlerts(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  tick: number,
  outcomes: readonly RobotOutcome[],
): Promise<void> {
  const resumedIds = toIds(outcomes.filter(hasStoppedWaiting));
  const alerts = outcomes.flatMap(({ robot, alert }) => {
    if (!alert) {
      return [];
    }
    const { severity, describe } = ALERT_TEMPLATES[alert];

    return [
      {
        simulationRunId,
        robotId: robot.id,
        category: alert,
        severity,
        message: describe(robot),
        createdTick: tick,
      },
    ];
  });

  if (resumedIds.length > 0) {
    await tx.alert.updateMany({
      where: { simulationRunId, robotId: { in: resumedIds }, status: 'OPEN' },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
  }

  if (alerts.length > 0) {
    await tx.alert.createMany({ data: alerts });
  }
}

function toEvents(
  outcome: RobotOutcome,
): Pick<Prisma.SimulationEventCreateManyInput, 'eventType' | 'payload'>[] {
  const { robot, waitReason, newPath, alert } = outcome;
  const events: ReturnType<typeof toEvents> = [];

  if (robot.nextStep && newPath) {
    events.push({
      eventType: 'ROUTE_REPLANNED',
      payload: { reason: robot.waitReason },
    });
  }

  if (hasStartedWaiting(outcome)) {
    events.push({
      eventType: 'ROBOT_WAITING',
      payload: { reason: waitReason },
    });
  }

  if (hasStoppedWaiting(outcome)) {
    events.push({ eventType: 'ROBOT_RESUMED' });
  }

  if (alert === 'DEADLOCK') {
    events.push({
      eventType: 'DEADLOCK_DETECTED',
      payload: { reason: waitReason },
    });
  }

  return events;
}

async function saveEvents(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  tick: number,
  outcomes: readonly RobotOutcome[],
): Promise<void> {
  const events = outcomes.flatMap((outcome) =>
    toEvents(outcome).map((event) => ({
      ...event,
      simulationRunId,
      robotId: outcome.robot.id,
      tick,
    })),
  );

  if (events.length > 0) {
    await tx.simulationEvent.createMany({ data: events });
  }
}

export async function saveTick(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  tick: number,
  outcomes: readonly RobotOutcome[],
): Promise<void> {
  await saveRobots(tx, simulationRunId, tick, outcomes);
  await createRoutes(tx, simulationRunId, tick, outcomes);
  await advanceRoutes(tx, simulationRunId, outcomes);
  await saveAlerts(tx, simulationRunId, tick, outcomes);
  await saveEvents(tx, simulationRunId, tick, outcomes);
  await tx.simulationRun.update({
    where: { id: simulationRunId },
    data: { currentTick: tick },
  });
}
