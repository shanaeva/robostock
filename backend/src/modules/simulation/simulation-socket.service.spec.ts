import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationSocketService } from './simulation-socket.service.js';

const HEARTBEAT_MS = 30_000;

describe('SimulationSocketService', () => {
  let server: EventEmitter;
  let service: SimulationSocketService;
  let checkClients: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    server = new EventEmitter();
    service = new SimulationSocketService(
      { httpAdapter: { getHttpServer: () => server } } as never,
      { get: () => undefined } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    checkClients = vi.spyOn(service, 'checkClients').mockResolvedValue();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('checks its clients every 30 seconds', () => {
    service.onApplicationBootstrap();

    vi.advanceTimersByTime(HEARTBEAT_MS - 1);
    expect(checkClients).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(checkClients).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(HEARTBEAT_MS * 2);
    expect(checkClients).toHaveBeenCalledTimes(3);
    service.onModuleDestroy();
  });

  it('stops checking on shutdown', () => {
    service.onApplicationBootstrap();
    service.onModuleDestroy();

    vi.advanceTimersByTime(HEARTBEAT_MS * 3);

    expect(checkClients).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('survives a connection that breaks during the handshake', () => {
    const socket = new PassThrough();
    service.onApplicationBootstrap();
    server.emit('upgrade', { url: '/', headers: {} }, socket, Buffer.alloc(0));

    socket.emit('error', new Error('reset'));

    expect(socket.destroyed).toBe(true);
    service.onModuleDestroy();
  });

  it('can be destroyed before it has started', () => {
    expect(() => {
      service.onModuleDestroy();
    }).not.toThrow();
  });
});
