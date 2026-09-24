import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '../shared/types.js';
import { config } from './config.js';
import { getSessionUser, parseCookies, SESSION_COOKIE } from './auth.js';
import { createLogger } from './logger.js';

const log = createLogger('socket');

export type IO = Server<ClientToServerEvents, ServerToClientEvents>;

let io: IO | null = null;

export function initRealtime(server: HttpServer): IO {
  io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    cors: { origin: config.corsOrigins, credentials: true },
  });

  // Same httpOnly session cookie as the REST API.
  io.use((socket, next) => {
    getSessionUser(parseCookies(socket.handshake.headers.cookie)[SESSION_COOKIE])
      .then((found) => {
        if (!found) return next(new Error('unauthorized'));
        socket.data.user = found.user;
        next();
      })
      .catch(() => next(new Error('unauthorized')));
  });

  io.on('connection', (socket) => {
    log.debug(`dashboard connected ${socket.id} (${socket.data.user?.email ?? '?'})`);
    socket.on('disconnect', () => log.debug(`dashboard disconnected ${socket.id}`));
  });

  return io;
}

/** Typed broadcast helper — safe to call before the socket server is initialised (e.g. in scripts). */
export function emit<E extends keyof ServerToClientEvents>(
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
): void {
  io?.emit(event, ...args);
}
