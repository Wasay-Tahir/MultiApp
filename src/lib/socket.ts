import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/types';

export type MultiBiteSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createSocket(): MultiBiteSocket {
  return io({
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    withCredentials: true, // session cookie authenticates the handshake
    reconnectionDelayMax: 5000,
  });
}
