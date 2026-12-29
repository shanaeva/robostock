import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client.js';

type RunInput = Partial<Prisma.SimulationRunUncheckedCreateInput>;
type StateInput = Partial<Prisma.RobotRuntimeStateUncheckedCreateInput>;
type TaskInput = Partial<Prisma.TransportTaskUncheckedCreateInput>;
type AssignmentInput = Partial<Prisma.TaskAssignmentUncheckedCreateInput>;
type RouteInput = Partial<Prisma.RouteUncheckedCreateInput>;
type AlertInput = Partial<Prisma.AlertUncheckedCreateInput>;

const violationOf = (constraint: string): RegExp =>
  new RegExp(`constraint:? ["\`]${constraint}["\`]`);

describe('Dispatcher schema with PostgreSQL', () => {
  const finishedAt = new Date('2026-12-10T10:00:00.000Z');
  const stopped = { status: 'STOPPED', endedAt: finishedAt } as const;
  const completed = {
    status: 'COMPLETED',
    assignedRobotId: null,
    completedAt: finishedAt,
  } as const;
  const failed = {
    status: 'ERROR',
    assignedRobotId: null,
    errorReason: 'TARGET_UNREACHABLE',
  } as const;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: inject('testDatabaseUrl') }),
  });
  let userIds: string[];
  let ownerId: string;
  let warehouseId: string;
  let robotId: string;

  const createUser = async (email: string) => {
    const user = await prisma.user.create({
      data: { email, name: 'Dispatcher user', passwordHash: 'unused' },
    });
    userIds.push(user.id);

    return user;
  };
  const createWarehouse = (name: string) =>
    prisma.warehouse.create({ data: { ownerId, name, width: 20, height: 20 } });
  const createRobot = (x: number, y: number, warehouse = warehouseId) =>
    prisma.robot.create({
      data: { warehouseId: warehouse, name: 'Robot', x, y },
    });
  const createRun = (data: RunInput = {}) =>
    prisma.simulationRun.create({ data: { warehouseId, ...data } });
  const createState = (simulationRunId: string, data: StateInput = {}) =>
    prisma.robotRuntimeState.create({
      data: { simulationRunId, robotId, x: 1, y: 1, ...data },
    });
  const createTask = (data: TaskInput = {}) =>
    prisma.transportTask.create({
      data: {
        warehouseId,
        pickupX: 1,
        pickupY: 2,
        dropoffX: 8,
        dropoffY: 9,
        ...data,
      },
    });
  const updateTask = (
    id: string,
    data: Prisma.TransportTaskUncheckedUpdateInput,
  ) => prisma.transportTask.update({ where: { id }, data });
  const assignTask = (id: string, robot = robotId) =>
    updateTask(id, { status: 'IN_PROGRESS', assignedRobotId: robot });
  const createAssignedTask = (robot = robotId) =>
    createTask({ status: 'IN_PROGRESS', assignedRobotId: robot });
  const setCargo = (carriedTaskId: string | null) =>
    prisma.robot.update({ where: { id: robotId }, data: { carriedTaskId } });
  const createCarriedTask = async () => {
    const task = await createAssignedTask();
    await setCargo(task.id);

    return task;
  };
  const createAssignment = (
    simulationRunId: string,
    taskId: string,
    data: AssignmentInput = {},
  ) =>
    prisma.taskAssignment.create({
      data: { simulationRunId, taskId, robotId, assignedTick: 0, ...data },
    });
  const createRoute = (simulationRunId: string, data: RouteInput = {}) =>
    prisma.route.create({
      data: {
        simulationRunId,
        robotId,
        targetX: 8,
        targetY: 9,
        algorithm: 'BFS',
        createdTick: 0,
        ...data,
      },
    });
  const createAlert = (simulationRunId: string, data: AlertInput = {}) =>
    prisma.alert.create({
      data: {
        simulationRunId,
        category: 'DEADLOCK',
        severity: 'WARNING',
        message: 'Deadlock',
        createdTick: 0,
        ...data,
      },
    });
  const findRobot = () =>
    prisma.robot.findUniqueOrThrow({ where: { id: robotId } });
  const findTask = (id: string) =>
    prisma.transportTask.findUniqueOrThrow({ where: { id } });

  const createRunWithHistory = async (taskId: string) => {
    const run = await createRun();
    await createState(run.id);
    const assignment = await createAssignment(run.id, taskId);
    await createRoute(run.id, {
      assignmentId: assignment.id,
      steps: { create: [{ stepNumber: 0, x: 1, y: 1 }] },
    });
    await prisma.simulationEvent.create({
      data: {
        simulationRunId: run.id,
        robotId,
        taskId,
        tick: 0,
        eventType: 'TASK_ASSIGNED',
      },
    });
    await createAlert(run.id, { robotId, taskId });

    return run;
  };
  const countRunHistory = async (simulationRunId: string) => {
    const where = { simulationRunId };

    return {
      states: await prisma.robotRuntimeState.count({ where }),
      assignments: await prisma.taskAssignment.count({ where }),
      routes: await prisma.route.count({ where }),
      steps: await prisma.routeStep.count({ where: { route: where } }),
      events: await prisma.simulationEvent.count({ where }),
      alerts: await prisma.alert.count({ where }),
    };
  };
  const fullHistory = {
    states: 1,
    assignments: 1,
    routes: 1,
    steps: 1,
    events: 1,
    alerts: 1,
  };
  const emptyHistory = {
    states: 0,
    assignments: 0,
    routes: 0,
    steps: 0,
    events: 0,
    alerts: 0,
  };

  beforeEach(async () => {
    userIds = [];
    ownerId = (await createUser('dispatcher-owner@example.com')).id;
    warehouseId = (await createWarehouse('Dispatcher warehouse')).id;
    robotId = (await createRobot(1, 1)).id;
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('simulation runs', () => {
    it('starts running at tick zero with the default tick duration', async () => {
      expect(await createRun()).toMatchObject({
        warehouseId,
        status: 'RUNNING',
        tickDurationMs: 500,
        currentTick: 0n,
        endedAt: null,
      });
    });

    it.each([
      ['RUNNING', 'RUNNING'],
      ['RUNNING', 'PAUSED'],
      ['PAUSED', 'RUNNING'],
      ['PAUSED', 'PAUSED'],
    ] as const)(
      'rejects a second active run: %s then %s',
      async (first, second) => {
        await createRun({ status: first });

        await expect(createRun({ status: second })).rejects.toThrow(
          violationOf('simulation_runs_active_warehouse_key'),
        );
      },
    );

    it('keeps stopped runs as history next to one active run', async () => {
      await createRun(stopped);
      await createRun(stopped);
      const active = await createRun();

      expect(
        await prisma.simulationRun.findMany({
          where: { warehouseId, status: { not: 'STOPPED' } },
          select: { id: true },
        }),
      ).toEqual([{ id: active.id }]);
      expect(await prisma.simulationRun.count({ where: { warehouseId } })).toBe(
        3,
      );
    });

    it('does not reactivate a stopped run next to an active one', async () => {
      const old = await createRun(stopped);
      await createRun();

      await expect(
        prisma.simulationRun.update({
          where: { id: old.id },
          data: { status: 'RUNNING', endedAt: null },
        }),
      ).rejects.toThrow(violationOf('simulation_runs_active_warehouse_key'));
    });

    it('runs different warehouses independently', async () => {
      const other = await createWarehouse('Second warehouse');
      await createRun();

      expect(await createRun({ warehouseId: other.id })).toMatchObject({
        warehouseId: other.id,
        status: 'RUNNING',
      });
    });

    it('lets exactly one of several concurrent starts succeed', async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => createRun()),
      );
      const rejected = results.filter((result) => result.status === 'rejected');

      expect(rejected).toHaveLength(4);
      for (const { reason } of rejected) {
        expect(String(reason)).toMatch(
          violationOf('simulation_runs_active_warehouse_key'),
        );
      }
      expect(await prisma.simulationRun.count({ where: { warehouseId } })).toBe(
        1,
      );
    });

    it.each([50, 5000])(
      'accepts the boundary tick duration of %i ms',
      async (tickDurationMs) => {
        expect(await createRun({ tickDurationMs })).toMatchObject({
          tickDurationMs,
        });
      },
    );

    it.each<[string, RunInput, string]>([
      ['a short tick', { tickDurationMs: 49 }, 'tick_duration_check'],
      ['a long tick', { tickDurationMs: 5001 }, 'tick_duration_check'],
      ['a negative tick', { currentTick: -1 }, 'current_tick_check'],
      ['a stopped run without an end', { status: 'STOPPED' }, 'ended_check'],
      ['a running run with an end', { endedAt: finishedAt }, 'ended_check'],
      [
        'a paused run with an end',
        { status: 'PAUSED', endedAt: finishedAt },
        'ended_check',
      ],
    ])('rejects %s', async (_, data, constraint) => {
      await expect(createRun(data)).rejects.toThrow(
        violationOf(`simulation_runs_${constraint}`),
      );
    });
  });

  describe('transport tasks', () => {
    it('is queued without a robot by default', async () => {
      expect(await createTask()).toMatchObject({
        status: 'QUEUED',
        assignedRobotId: null,
        errorReason: null,
        completedAt: null,
      });
    });

    it.each<[string, TaskInput]>([
      ['pickup at the origin cell', { pickupX: 0, pickupY: 0 }],
      ['dropoff at the origin cell', { dropoffX: 0, dropoffY: 0 }],
      ['points in one column', { dropoffX: 1 }],
      ['points in one row', { dropoffY: 2 }],
    ])('accepts %s', async (_, data) => {
      expect(await createTask(data)).toMatchObject(data);
    });

    it.each<[string, TaskInput, string]>([
      ['negative pickup x', { pickupX: -1 }, 'coordinates_check'],
      ['negative pickup y', { pickupY: -1 }, 'coordinates_check'],
      ['negative dropoff x', { dropoffX: -1 }, 'coordinates_check'],
      ['negative dropoff y', { dropoffY: -1 }, 'coordinates_check'],
      [
        'identical points',
        { dropoffX: 1, dropoffY: 2 },
        'distinct_points_check',
      ],
      [
        'work in progress without a robot',
        { status: 'IN_PROGRESS' },
        'assignment_check',
      ],
      [
        'completion without a time',
        { ...completed, completedAt: null },
        'completion_check',
      ],
      [
        'a completion time on a queued task',
        { completedAt: finishedAt },
        'completion_check',
      ],
      [
        'an error without a reason',
        { ...failed, errorReason: null },
        'error_check',
      ],
      [
        'an error reason on a queued task',
        { errorReason: 'TARGET_UNREACHABLE' },
        'error_check',
      ],
    ])('rejects %s', async (_, data, constraint) => {
      await expect(createTask(data)).rejects.toThrow(
        violationOf(`transport_tasks_${constraint}`),
      );
    });

    it.each<[string, TaskInput]>([
      ['QUEUED', {}],
      ['COMPLETED', completed],
      ['ERROR', failed],
    ])('rejects a robot on a %s task', async (_, data) => {
      await expect(
        createTask({ ...data, assignedRobotId: robotId }),
      ).rejects.toThrow(violationOf('transport_tasks_assignment_check'));
    });

    it('gives a robot only one unfinished task', async () => {
      await createAssignedTask();
      const second = await createTask();

      await expect(assignTask(second.id)).rejects.toThrow(
        violationOf('transport_tasks_assignedRobotId_warehouseId_key'),
      );
      expect(await findTask(second.id)).toMatchObject({ status: 'QUEUED' });
    });

    it('lets a robot take the next task after finishing the first', async () => {
      const first = await createAssignedTask();
      await updateTask(first.id, completed);

      expect(await createAssignedTask()).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: robotId,
      });
    });

    it('lets exactly one of two concurrent assignments claim a robot', async () => {
      const tasks = [await createTask(), await createTask()];
      const results = await Promise.allSettled(
        tasks.map((task) => assignTask(task.id)),
      );

      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        await prisma.transportTask.count({
          where: { assignedRobotId: robotId },
        }),
      ).toBe(1);
    });

    it('rejects a robot of another warehouse', async () => {
      const other = await createWarehouse('Second warehouse');
      const foreignRobot = await createRobot(1, 1, other.id);
      const task = await createTask();

      await expect(assignTask(task.id, foreignRobot.id)).rejects.toThrow(
        violationOf('transport_tasks_assignedRobotId_warehouseId_fkey'),
      );
    });

    it('keeps its robot in the same warehouse', async () => {
      const other = await createWarehouse('Second warehouse');
      const task = await createAssignedTask();

      await expect(
        prisma.robot.update({
          where: { id: robotId },
          data: { warehouseId: other.id },
        }),
      ).rejects.toThrow(
        violationOf('transport_tasks_assignedRobotId_warehouseId_fkey'),
      );
      expect(await findTask(task.id)).toMatchObject({ warehouseId });
    });

    it('outlives the account that created it', async () => {
      const author = await createUser('dispatcher-author@example.com');
      const task = await createTask({ createdByUserId: author.id });
      await prisma.user.delete({ where: { id: author.id } });

      expect(await findTask(task.id)).toMatchObject({ createdByUserId: null });
    });
  });

  describe('cargo', () => {
    it('is loaded from the assigned task and released on completion', async () => {
      const task = await createAssignedTask();
      await setCargo(task.id);
      expect(await findRobot()).toMatchObject({ carriedTaskId: task.id });

      await prisma.$transaction([
        setCargo(null),
        updateTask(task.id, completed),
      ]);

      expect(await findRobot()).toMatchObject({ carriedTaskId: null });
      expect(await findTask(task.id)).toMatchObject(completed);
    });

    it.each<[string, () => Promise<{ id: string }>]>([
      ['an unknown', () => Promise.resolve({ id: randomUUID() })],
      ['a queued', () => createTask()],
      ['a completed', () => createTask(completed)],
      ['a failed', () => createTask(failed)],
      [
        "another robot's",
        async () => createAssignedTask((await createRobot(2, 1)).id),
      ],
    ])('cannot be loaded from %s task', async (_, prepareTask) => {
      const task = await prepareTask();

      await expect(setCargo(task.id)).rejects.toThrow(
        violationOf('robots_carriedTaskId_id_fkey'),
      );
      expect(await findRobot()).toMatchObject({ carriedTaskId: null });
    });

    it.each<[string, () => Promise<Prisma.TransportTaskUncheckedUpdateInput>]>([
      ['completed', () => Promise.resolve(completed)],
      ['failed', () => Promise.resolve(failed)],
      [
        'queued again',
        () => Promise.resolve({ status: 'QUEUED', assignedRobotId: null }),
      ],
      [
        'reassigned',
        async () => ({ assignedRobotId: (await createRobot(2, 1)).id }),
      ],
    ])(
      'keeps its task from being %s while on the robot',
      async (_, prepareChange) => {
        const task = await createCarriedTask();
        const change = await prepareChange();

        await expect(updateTask(task.id, change)).rejects.toThrow(
          violationOf('robots_carriedTaskId_id_fkey'),
        );
        expect(await findRobot()).toMatchObject({ carriedTaskId: task.id });
        expect(await findTask(task.id)).toMatchObject({
          status: 'IN_PROGRESS',
          assignedRobotId: robotId,
        });
      },
    );

    it('keeps its task from being deleted', async () => {
      const task = await createCarriedTask();

      await expect(
        prisma.transportTask.delete({ where: { id: task.id } }),
      ).rejects.toThrow(violationOf('robots_carriedTaskId_id_fkey'));
    });

    it.each<[string, () => Promise<unknown>]>([
      ['an unfinished task', () => createAssignedTask()],
      ['cargo', () => createCarriedTask()],
    ])('keeps a robot with %s from being deleted', async (_, prepare) => {
      await prepare();

      await expect(
        prisma.robot.delete({ where: { id: robotId } }),
      ).rejects.toThrow(
        violationOf('transport_tasks_assignedRobotId_warehouseId_fkey'),
      );
    });

    it('stays on a robot moved by the editor', async () => {
      const task = await createCarriedTask();
      await prisma.robot.update({
        where: { id: robotId },
        data: { x: 5, y: 6 },
      });

      expect(await findRobot()).toMatchObject({
        x: 5,
        y: 6,
        carriedTaskId: task.id,
      });
    });

    it('is not loaded when the loading transaction fails later', async () => {
      const task = await createAssignedTask();

      await expect(
        prisma.$transaction([
          setCargo(task.id),
          updateTask(task.id, { errorReason: 'BROKEN' }),
        ]),
      ).rejects.toThrow(violationOf('transport_tasks_error_check'));
      expect(await findRobot()).toMatchObject({ carriedTaskId: null });
    });

    it('is not lost when the unloading transaction fails later', async () => {
      const task = await createCarriedTask();

      await expect(
        prisma.$transaction([
          setCargo(null),
          updateTask(task.id, { ...completed, completedAt: null }),
        ]),
      ).rejects.toThrow(violationOf('transport_tasks_completion_check'));
      expect(await findRobot()).toMatchObject({ carriedTaskId: task.id });
      expect(await findTask(task.id)).toMatchObject({ status: 'IN_PROGRESS' });
    });

    it('stays consistent when loading races with completion', async () => {
      const task = await createAssignedTask();
      const [loading, completion] = await Promise.allSettled([
        setCargo(task.id),
        updateTask(task.id, completed),
      ]);
      const loaded = loading.status === 'fulfilled';

      expect(completion.status).toBe(loaded ? 'rejected' : 'fulfilled');
      expect(await findRobot()).toMatchObject({
        carriedTaskId: loaded ? task.id : null,
      });
      expect(await findTask(task.id)).toMatchObject({
        status: loaded ? 'IN_PROGRESS' : 'COMPLETED',
      });
    });

    it('survives a stop and a new start together with the robot position', async () => {
      const task = await createCarriedTask();
      const firstRun = await createRun();
      await prisma.$transaction([
        prisma.robot.update({ where: { id: robotId }, data: { x: 4, y: 7 } }),
        prisma.simulationRun.update({
          where: { id: firstRun.id },
          data: stopped,
        }),
      ]);
      const secondRun = await createRun();

      expect(secondRun.id).not.toBe(firstRun.id);
      expect(await findRobot()).toMatchObject({
        x: 4,
        y: 7,
        carriedTaskId: task.id,
      });
      expect(await findTask(task.id)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: robotId,
      });
    });
  });

  describe('robot runtime states', () => {
    let runId: string;

    beforeEach(async () => {
      runId = (await createRun()).id;
    });

    it('starts idle and active', async () => {
      expect(await createState(runId)).toMatchObject({
        phase: 'IDLE',
        mode: 'ACTIVE',
        targetX: null,
        targetY: null,
        waitReason: null,
        waitingSinceTick: null,
        updatedTick: 0n,
      });
    });

    it('stores one state per robot and run', async () => {
      await createState(runId);

      await expect(createState(runId, { x: 2 })).rejects.toThrow(
        violationOf('robot_runtime_states_simulationRunId_robotId_key'),
      );
    });

    it('never places two robots of a run in one cell', async () => {
      const other = await createRobot(2, 1);
      await createState(runId);
      const state = await createState(runId, { robotId: other.id, x: 2 });

      await expect(
        prisma.robotRuntimeState.update({
          where: { id: state.id },
          data: { x: 1 },
        }),
      ).rejects.toThrow(
        violationOf('robot_runtime_states_simulationRunId_x_y_key'),
      );
    });

    it('allows the same cell in another run', async () => {
      await createState(runId);
      const otherRun = await createRun(stopped);

      expect(await createState(otherRun.id)).toMatchObject({ x: 1, y: 1 });
    });

    describe('moving a follower into the cell of its leader', () => {
      let leaderId: string;

      const moveTo = async (followerX: number, leaderX: number) =>
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SET CONSTRAINTS "robot_runtime_states_simulationRunId_x_y_key" DEFERRED`;
          for (const [robot, x] of [
            [robotId, followerX],
            [leaderId, leaderX],
          ] as const) {
            await tx.robotRuntimeState.update({
              where: {
                simulationRunId_robotId: {
                  simulationRunId: runId,
                  robotId: robot,
                },
              },
              data: { x },
            });
          }
          await tx.$executeRaw`SET CONSTRAINTS "robot_runtime_states_simulationRunId_x_y_key" IMMEDIATE`;
        });
      const findCells = () =>
        prisma.robotRuntimeState.findMany({
          where: { simulationRunId: runId },
          orderBy: { x: 'asc' },
          select: { robotId: true, x: true },
        });

      beforeEach(async () => {
        leaderId = (await createRobot(2, 1)).id;
        await createState(runId);
        await createState(runId, { robotId: leaderId, x: 2 });
      });

      it('succeeds when the leader moves on in the same transaction', async () => {
        await moveTo(2, 3);

        expect(await findCells()).toEqual([
          { robotId, x: 2 },
          { robotId: leaderId, x: 3 },
        ]);
      });

      it('is rolled back when the leader stays', async () => {
        await expect(moveTo(2, 2)).rejects.toThrow(
          violationOf('robot_runtime_states_simulationRunId_x_y_key'),
        );

        expect(await findCells()).toEqual([
          { robotId, x: 1 },
          { robotId: leaderId, x: 2 },
        ]);
      });
    });

    it('accepts a waiting robot and its target at the origin cell', async () => {
      const data = {
        x: 0,
        y: 0,
        targetX: 0,
        targetY: 0,
        mode: 'WAITING',
        waitReason: 'CELL_OCCUPIED',
        waitingSinceTick: 0n,
      } as const;

      expect(await createState(runId, data)).toMatchObject(data);
    });

    it.each<[string, StateInput, string]>([
      ['negative x', { x: -1 }, 'coordinates_check'],
      ['negative y', { y: -1 }, 'coordinates_check'],
      ['a target without y', { targetX: 1 }, 'target_pair_check'],
      ['a target without x', { targetY: 1 }, 'target_pair_check'],
      [
        'a negative target x',
        { targetX: -1, targetY: 1 },
        'target_coordinates_check',
      ],
      [
        'a negative target y',
        { targetX: 1, targetY: -1 },
        'target_coordinates_check',
      ],
      [
        'waiting without a reason',
        { mode: 'WAITING', waitingSinceTick: 1 },
        'wait_reason_check',
      ],
      [
        'waiting without a starting tick',
        { mode: 'WAITING', waitReason: 'NO_PATH' },
        'waiting_since_check',
      ],
      [
        'a wait reason on an active robot',
        { waitReason: 'NO_PATH' },
        'wait_reason_check',
      ],
      [
        'a waiting tick on a faulty robot',
        { mode: 'FAULTY', waitingSinceTick: 1 },
        'waiting_since_check',
      ],
      ['a negative update tick', { updatedTick: -1 }, 'ticks_check'],
      [
        'a negative waiting tick',
        { mode: 'WAITING', waitReason: 'NO_PATH', waitingSinceTick: -1 },
        'ticks_check',
      ],
    ])('rejects %s', async (_, data, constraint) => {
      await expect(createState(runId, data)).rejects.toThrow(
        violationOf(`robot_runtime_states_${constraint}`),
      );
    });
  });

  describe('task assignments', () => {
    let runId: string;

    beforeEach(async () => {
      runId = (await createRun()).id;
    });

    it('allows one active assignment per task', async () => {
      const task = await createTask();
      const other = await createRobot(2, 1);
      await createAssignment(runId, task.id);

      await expect(
        createAssignment(runId, task.id, { robotId: other.id }),
      ).rejects.toThrow(violationOf('task_assignments_active_task_key'));
    });

    it('allows one active assignment per robot', async () => {
      await createAssignment(runId, (await createTask()).id);
      const second = await createTask();

      await expect(createAssignment(runId, second.id)).rejects.toThrow(
        violationOf('task_assignments_active_robot_key'),
      );
    });

    it('reassigns the same pair in a new run after cancellation', async () => {
      const task = await createTask();
      const { id } = await createAssignment(runId, task.id);
      await prisma.taskAssignment.update({
        where: { id },
        data: { status: 'CANCELLED', finishedAt },
      });
      await prisma.simulationRun.update({
        where: { id: runId },
        data: stopped,
      });
      const nextRun = await createRun();

      expect(await createAssignment(nextRun.id, task.id)).toMatchObject({
        status: 'ACTIVE',
        simulationRunId: nextRun.id,
      });
    });

    it.each<[string, AssignmentInput, string]>([
      ['a negative tick', { assignedTick: -1 }, 'assigned_tick_check'],
      ['an active one with an end', { finishedAt }, 'finished_check'],
      [
        'a completed one without an end',
        { status: 'COMPLETED' },
        'finished_check',
      ],
      [
        'a cancelled one without an end',
        { status: 'CANCELLED' },
        'finished_check',
      ],
    ])('rejects %s', async (_, data, constraint) => {
      const task = await createTask();

      await expect(createAssignment(runId, task.id, data)).rejects.toThrow(
        violationOf(`task_assignments_${constraint}`),
      );
    });
  });

  describe('routes', () => {
    let runId: string;

    beforeEach(async () => {
      runId = (await createRun()).id;
    });

    it('allows one active route per robot and run', async () => {
      await createRoute(runId);

      await expect(createRoute(runId)).rejects.toThrow(
        violationOf('routes_active_robot_key'),
      );
    });

    it('keeps replaced and completed routes next to the active one', async () => {
      await createRoute(runId, { status: 'REPLACED' });
      await createRoute(runId, { status: 'COMPLETED' });

      expect(await createRoute(runId)).toMatchObject({
        status: 'ACTIVE',
        currentStep: 0,
      });
    });

    it('accepts a route to the origin cell', async () => {
      const step = { stepNumber: 0, x: 0, y: 0 };
      const { id } = await createRoute(runId, {
        targetX: 0,
        targetY: 0,
        steps: { create: [step] },
      });

      expect(
        await prisma.route.findUniqueOrThrow({
          where: { id },
          include: { steps: true },
        }),
      ).toMatchObject({ targetX: 0, targetY: 0, steps: [step] });
    });

    it('rejects a step of an unknown route', async () => {
      await expect(
        prisma.routeStep.create({
          data: { routeId: randomUUID(), stepNumber: 0, x: 1, y: 1 },
        }),
      ).rejects.toThrow(violationOf('route_steps_routeId_fkey'));
    });

    it.each<[string, RouteInput, string]>([
      ['negative target x', { targetX: -1 }, 'target_check'],
      ['negative target y', { targetY: -1 }, 'target_check'],
      ['a negative step', { currentStep: -1 }, 'current_step_check'],
      ['a negative tick', { createdTick: -1 }, 'created_tick_check'],
    ])('rejects %s', async (_, data, constraint) => {
      await expect(createRoute(runId, data)).rejects.toThrow(
        violationOf(`routes_${constraint}`),
      );
    });

    it.each([
      ['a repeated number', 0, 1, 1, 'routeId_stepNumber_key'],
      ['a negative number', -1, 1, 1, 'step_number_check'],
      ['negative x', 1, -1, 1, 'coordinates_check'],
      ['negative y', 1, 1, -1, 'coordinates_check'],
    ] as const)(
      'rejects a step with %s',
      async (_, stepNumber, x, y, constraint) => {
        const route = await createRoute(runId, {
          steps: { create: [{ stepNumber: 0, x: 1, y: 1 }] },
        });

        await expect(
          prisma.routeStep.create({
            data: { routeId: route.id, stepNumber, x, y },
          }),
        ).rejects.toThrow(violationOf(`route_steps_${constraint}`));
      },
    );
  });

  describe('events and alerts', () => {
    let runId: string;

    beforeEach(async () => {
      runId = (await createRun()).id;
    });

    it('orders events of one tick by the order they were written', async () => {
      const eventTypes = [
        'ROBOT_PHASE_CHANGED',
        'ROBOT_UNLOADED',
        'TASK_COMPLETED',
      ] as const;
      const payload = { from: 'UNLOADING', to: 'IDLE' };
      for (const eventType of eventTypes) {
        await prisma.simulationEvent.create({
          data: {
            simulationRunId: runId,
            tick: 4,
            eventType,
            payload,
            createdAt: finishedAt,
          },
        });
      }

      expect(
        await prisma.simulationEvent.findMany({
          where: { simulationRunId: runId },
          orderBy: { sequence: 'desc' },
          select: { eventType: true, payload: true },
        }),
      ).toEqual([
        { eventType: 'TASK_COMPLETED', payload },
        { eventType: 'ROBOT_UNLOADED', payload },
        { eventType: 'ROBOT_PHASE_CHANGED', payload },
      ]);
    });

    it('never repeats a sequence number within a run', async () => {
      const data = {
        simulationRunId: runId,
        tick: 0,
        eventType: 'SIMULATION_STARTED',
      } as const;
      const { sequence } = await prisma.simulationEvent.create({ data });

      await expect(
        prisma.simulationEvent.create({ data: { ...data, sequence } }),
      ).rejects.toThrow(
        violationOf('simulation_events_simulationRunId_sequence_key'),
      );
    });

    it('rejects an event with a negative tick', async () => {
      await expect(
        prisma.simulationEvent.create({
          data: {
            simulationRunId: runId,
            tick: -1,
            eventType: 'SIMULATION_STARTED',
          },
        }),
      ).rejects.toThrow(violationOf('simulation_events_tick_check'));
    });

    it('resolves an alert with a time', async () => {
      const { id, status } = await createAlert(runId);
      expect(status).toBe('OPEN');

      expect(
        await prisma.alert.update({
          where: { id },
          data: { status: 'RESOLVED', resolvedAt: finishedAt },
        }),
      ).toMatchObject({ status: 'RESOLVED', resolvedAt: finishedAt });
    });

    it.each<[string, AlertInput, string]>([
      ['a negative tick', { createdTick: -1 }, 'created_tick_check'],
      [
        'a resolution time while open',
        { resolvedAt: finishedAt },
        'resolved_check',
      ],
      [
        'a resolved status without a time',
        { status: 'RESOLVED' },
        'resolved_check',
      ],
    ])('rejects an alert with %s', async (_, data, constraint) => {
      await expect(createAlert(runId, data)).rejects.toThrow(
        violationOf(`alerts_${constraint}`),
      );
    });
  });

  describe('deletion', () => {
    it.each<[string, () => Promise<unknown>]>([
      [
        'warehouse',
        () => prisma.warehouse.delete({ where: { id: warehouseId } }),
      ],
      ['owner', () => prisma.user.delete({ where: { id: ownerId } })],
    ])(
      'of the %s removes an active run, its history and cargo',
      async (_, remove) => {
        const task = await createTask({
          status: 'IN_PROGRESS',
          assignedRobotId: robotId,
          createdByUserId: ownerId,
        });
        await setCargo(task.id);
        const run = await createRunWithHistory(task.id);
        expect(await countRunHistory(run.id)).toEqual(fullHistory);

        await remove();

        const where = { warehouseId };
        expect(await countRunHistory(run.id)).toEqual(emptyHistory);
        expect(await prisma.simulationRun.count({ where })).toBe(0);
        expect(await prisma.transportTask.count({ where })).toBe(0);
        expect(await prisma.robot.count({ where })).toBe(0);
      },
    );

    it('of a warehouse leaves other warehouses untouched', async () => {
      const task = await createCarriedTask();
      const other = await createWarehouse('Second warehouse');
      await prisma.warehouse.delete({ where: { id: other.id } });

      expect(await findRobot()).toMatchObject({ carriedTaskId: task.id });
    });

    it('of a run keeps robots, cargo and tasks', async () => {
      const task = await createCarriedTask();
      const run = await createRunWithHistory(task.id);

      await prisma.simulationRun.delete({ where: { id: run.id } });

      expect(await countRunHistory(run.id)).toEqual(emptyHistory);
      expect(await findRobot()).toMatchObject({ carriedTaskId: task.id });
      expect(await findTask(task.id)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: robotId,
      });
    });

    it('of a finished task keeps its route, events and alerts', async () => {
      const task = await createTask(completed);
      const run = await createRunWithHistory(task.id);

      await prisma.transportTask.delete({ where: { id: task.id } });

      const where = { simulationRunId: run.id };
      const references = { robotId, taskId: null };
      expect(await countRunHistory(run.id)).toEqual({
        ...fullHistory,
        assignments: 0,
      });
      expect(await prisma.route.findFirst({ where })).toMatchObject({
        assignmentId: null,
      });
      expect(await prisma.simulationEvent.findFirst({ where })).toMatchObject(
        references,
      );
      expect(await prisma.alert.findFirst({ where })).toMatchObject(references);
    });

    it('of an idle robot keeps finished tasks, events and alerts', async () => {
      const task = await createTask(completed);
      const run = await createRunWithHistory(task.id);

      await prisma.robot.delete({ where: { id: robotId } });

      const where = { simulationRunId: run.id };
      const references = { robotId: null, taskId: task.id };
      expect(await countRunHistory(run.id)).toEqual({
        ...emptyHistory,
        events: 1,
        alerts: 1,
      });
      expect(await prisma.simulationEvent.findFirst({ where })).toMatchObject(
        references,
      );
      expect(await prisma.alert.findFirst({ where })).toMatchObject(references);
      expect(await findTask(task.id)).toMatchObject({ status: 'COMPLETED' });
    });
  });
});
