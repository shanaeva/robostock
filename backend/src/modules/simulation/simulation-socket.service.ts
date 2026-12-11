import { STATUS_CODES, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { WebSocket, WebSocketServer } from 'ws';
import { readCookie } from '../../common/cookies.js';
import type { Environment } from '../../config/environment.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { SimulationFeedService } from './simulation-feed.service.js';
import { SimulationSnapshotService } from './simulation-snapshot.service.js';
import { simulationRunIdSchema } from './simulation.schemas.js';
import { StreamConnection } from './stream-connection.js';

const STREAM_PATH = /^\/ws\/simulation-runs\/([^/?]+)(?:\?.*)?$/;
const HEARTBEAT_MS = 30_000;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const MAX_MESSAGE_BYTES = 1024;
const CLOSE_GOING_AWAY = 1001;
const CLOSE_POLICY_VIOLATION = 1008;
const CLOSE_INTERNAL_ERROR = 1011;

interface Client {
  runId: string;
  token: string | undefined;
  isAlive: boolean;
}

@Injectable()
export class SimulationSocketService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SimulationSocketService.name);
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_MESSAGE_BYTES,
  });
  private readonly clients = new Map<WebSocket, Client>();
  private readonly allowedOrigin: string;
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(ConfigService) config: ConfigService<Environment>,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SimulationFeedService) private readonly feed: SimulationFeedService,
    @Inject(SimulationSnapshotService)
    private readonly snapshots: SimulationSnapshotService,
  ) {
    this.allowedOrigin =
      config.get('FRONTEND_ORIGIN', { infer: true }) ?? 'http://localhost:3000';
  }

  onApplicationBootstrap(): void {
    const server = this.adapterHost.httpAdapter.getHttpServer() as Server;
    Object.assign(server, {
      shouldUpgradeCallback: ({ headers }: IncomingMessage) =>
        headers.upgrade?.toLowerCase() === 'websocket',
    });
    server.on('upgrade', (request, socket, head) => {
      void this.handleUpgrade(request, socket, head);
    });
    this.heartbeat = setInterval(() => {
      void this.checkClients();
    }, HEARTBEAT_MS);
  }

  onModuleDestroy(): void {
    clearInterval(this.heartbeat);

    for (const socket of this.clients.keys()) {
      socket.close(CLOSE_GOING_AWAY);
      socket.terminate();
    }
    this.sockets.close();
  }

  async checkClients(): Promise<void> {
    await Promise.all(
      [...this.clients].map(async ([socket, client]) => {
        if (!client.isAlive) {
          socket.terminate();

          return;
        }
        client.isAlive = false;
        socket.ping();

        try {
          await this.authorize(client.runId, client.token);
        } catch {
          socket.close(CLOSE_POLICY_VIOLATION);
        }
      }),
    );
  }

  private async handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    socket.on('error', () => socket.destroy());

    try {
      const runId = this.parseRunId(request);
      const token = this.readToken(request);
      await this.authorize(runId, token);
      this.sockets.handleUpgrade(request, socket, head, (client) => {
        this.connect(client, { runId, token, isAlive: true });
      });
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      socket.end(
        `HTTP/1.1 ${String(status)} ${STATUS_CODES[status] ?? ''}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
    }
  }

  private parseRunId({ url = '', headers }: IncomingMessage): string {
    const [, id] = STREAM_PATH.exec(url) ?? [];

    if (id === undefined) {
      throw new NotFoundException();
    }

    if (headers.origin !== this.allowedOrigin) {
      throw new ForbiddenException();
    }
    const runId = simulationRunIdSchema.safeParse(id);

    if (!runId.success) {
      throw new BadRequestException();
    }

    return runId.data.toLowerCase();
  }

  private readToken(request: IncomingMessage): string | undefined {
    try {
      return readCookie(request, 'access_token');
    } catch {
      throw new UnauthorizedException();
    }
  }

  private async authorize(
    runId: string,
    token: string | undefined,
  ): Promise<void> {
    const { user } = await this.auth.authenticate(token);
    const run = await this.prisma.simulationRun.findFirst({
      where: { id: runId, warehouse: { ownerId: user.id } },
      select: { id: true },
    });

    if (!run) {
      throw new NotFoundException();
    }
  }

  private connect(socket: WebSocket, client: Client): void {
    const connection = new StreamConnection({
      loadSnapshot: () => this.snapshots.load(client.runId),
      send: (message) => {
        if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
          socket.terminate();
        } else if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify(message));
        }
      },
      fail: () => {
        socket.close(CLOSE_INTERNAL_ERROR);
      },
    });
    const unsubscribe = this.feed.subscribe(client.runId, (update) => {
      connection.receive(update);
    });
    this.clients.set(socket, client);
    socket.on('pong', () => {
      client.isAlive = true;
    });
    socket.on('error', (error) => {
      this.logger.warn(`WebSocket client failed (${error.name}).`);
    });
    socket.on('close', () => {
      unsubscribe();
      this.clients.delete(socket);
    });
    void connection.synchronize();
  }
}
