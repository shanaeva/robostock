import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { getStatus } from './engine/robot-state.js';
import type {
  ListRobotStatesQuery,
  RobotRouteResponse,
  RobotStateResponse,
  RobotStatesResponse,
} from './simulation-robots.schemas.js';

export const robotState = {
  robotId: true,
  x: true,
  y: true,
  targetX: true,
  targetY: true,
  phase: true,
  mode: true,
  waitReason: true,
  waitingSinceTick: true,
  updatedTick: true,
  robot: {
    select: {
      name: true,
      carriedTaskId: true,
      assignedTask: { select: { id: true } },
    },
  },
} satisfies Prisma.RobotRuntimeStateSelect;

type RobotStateRow = Prisma.RobotRuntimeStateGetPayload<{
  select: typeof robotState;
}>;

export function toRobotState({
  robotId,
  x,
  y,
  targetX,
  targetY,
  phase,
  mode,
  waitReason,
  waitingSinceTick,
  updatedTick,
  robot: { name, carriedTaskId, assignedTask },
}: RobotStateRow): RobotStateResponse {
  return {
    robotId,
    name,
    position: { x, y },
    mode,
    status: getStatus({ mode, phase }),
    phase,
    currentTaskId: assignedTask?.id ?? null,
    carriedTaskId,
    hasCargo: carriedTaskId !== null,
    target:
      targetX === null || targetY === null ? null : { x: targetX, y: targetY },
    waitReason,
    waitingSinceTick:
      waitingSinceTick === null ? null : Number(waitingSinceTick),
    updatedTick: Number(updatedTick),
  };
}

@Injectable()
export class SimulationRobotsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(
    ownerId: string,
    runId: string,
    { status }: ListRobotStatesQuery,
  ): Promise<RobotStatesResponse> {
    const run = await this.prisma.simulationRun.findFirst({
      where: { id: runId, warehouse: { ownerId } },
      select: {
        robotStates: { select: robotState, orderBy: { robotId: 'asc' } },
      },
    });

    if (!run) {
      throw new NotFoundException('Симуляция не найдена.');
    }
    const items = run.robotStates.map(toRobotState);

    return {
      items:
        status === undefined
          ? items
          : items.filter((robot) => robot.status === status),
    };
  }

  async get(
    ownerId: string,
    runId: string,
    robotId: string,
  ): Promise<RobotStateResponse> {
    const state = await this.prisma.robotRuntimeState.findFirst({
      where: {
        simulationRunId: runId,
        robotId,
        simulationRun: { warehouse: { ownerId } },
      },
      select: robotState,
    });

    if (!state) {
      throw new NotFoundException('Робот не найден.');
    }

    return toRobotState(state);
  }

  async getRoute(
    ownerId: string,
    runId: string,
    robotId: string,
  ): Promise<RobotRouteResponse> {
    const route = await this.prisma.route.findFirst({
      where: {
        simulationRunId: runId,
        robotId,
        status: 'ACTIVE',
        simulationRun: { warehouse: { ownerId } },
      },
      select: {
        id: true,
        robotId: true,
        assignmentId: true,
        targetX: true,
        targetY: true,
        currentStep: true,
        algorithm: true,
        status: true,
        createdTick: true,
        steps: {
          select: { stepNumber: true, x: true, y: true },
          orderBy: { stepNumber: 'asc' },
        },
      },
    });

    if (!route) {
      throw new NotFoundException(
        'Робот не найден или у него нет активного маршрута.',
      );
    }
    const { targetX, targetY, createdTick, ...rest } = route;

    return {
      ...rest,
      target: { x: targetX, y: targetY },
      createdTick: Number(createdTick),
    };
  }
}
