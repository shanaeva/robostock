import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  Alert,
  Prisma,
  SimulationEvent,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  AlertsResponse,
  EventsResponse,
  ListAlertsQuery,
  ListEventsQuery,
} from './simulation-monitoring.schemas.js';

const isObject = (value: Prisma.JsonValue): value is Prisma.JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function toEventResponse(
  event: SimulationEvent,
): EventsResponse['items'][number] {
  return {
    id: event.id,
    simulationRunId: event.simulationRunId,
    robotId: event.robotId,
    taskId: event.taskId,
    tick: Number(event.tick),
    eventType: event.eventType,
    payload: isObject(event.payload) ? event.payload : null,
    createdAt: event.createdAt.toISOString(),
  };
}

function toAlertResponse({
  createdTick,
  createdAt,
  resolvedAt,
  ...alert
}: Alert): AlertsResponse['items'][number] {
  return {
    ...alert,
    createdTick: Number(createdTick),
    createdAt: createdAt.toISOString(),
    resolvedAt: resolvedAt?.toISOString() ?? null,
  };
}

function toPage<Row extends { id: string }, Item>(
  rows: readonly Row[],
  limit: number,
  toItem: (row: Row) => Item,
): { items: Item[]; nextCursor: string | null } {
  const page = rows.slice(0, limit);
  const last = rows.length > limit ? page.at(-1) : undefined;

  return { items: page.map(toItem), nextCursor: last?.id ?? null };
}

const matchDefined = (filter: object) =>
  Object.fromEntries(
    Object.entries(filter).filter(([, value]) => value !== undefined),
  );

@Injectable()
export class SimulationMonitoringService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listEvents(
    ownerId: string,
    runId: string,
    { limit, cursor, fromTick, toTick, ...filter }: ListEventsQuery,
  ): Promise<EventsResponse> {
    await this.requireRun(ownerId, runId);
    const before =
      cursor === undefined
        ? null
        : await this.prisma.simulationEvent.findFirst({
            where: { id: cursor, simulationRunId: runId },
            select: { sequence: true },
          });

    if (cursor !== undefined && !before) {
      throw new BadRequestException();
    }
    const rows = await this.prisma.simulationEvent.findMany({
      where: {
        ...matchDefined(filter),
        simulationRunId: runId,
        tick: {
          ...(fromTick !== undefined && { gte: fromTick }),
          ...(toTick !== undefined && { lte: toTick }),
        },
        ...(before && { sequence: { lt: before.sequence } }),
      },
      orderBy: { sequence: 'desc' },
      take: limit + 1,
    });

    return toPage(rows, limit, toEventResponse);
  }

  async listAlerts(
    ownerId: string,
    runId: string,
    { limit, cursor, ...filter }: ListAlertsQuery,
  ): Promise<AlertsResponse> {
    await this.requireRun(ownerId, runId);
    const before =
      cursor === undefined
        ? null
        : await this.prisma.alert.findFirst({
            where: { id: cursor, simulationRunId: runId },
            select: { id: true, createdAt: true },
          });

    if (cursor !== undefined && !before) {
      throw new BadRequestException();
    }
    const rows = await this.prisma.alert.findMany({
      where: {
        ...matchDefined(filter),
        simulationRunId: runId,
        ...(before && {
          OR: [
            { createdAt: { lt: before.createdAt } },
            { createdAt: before.createdAt, id: { lt: before.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    return toPage(rows, limit, toAlertResponse);
  }

  private async requireRun(ownerId: string, runId: string): Promise<void> {
    const run = await this.prisma.simulationRun.findFirst({
      where: { id: runId, warehouse: { ownerId } },
      select: { id: true },
    });

    if (!run) {
      throw new NotFoundException('Симуляция не найдена.');
    }
  }
}
