import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { z } from 'zod';
import { dateOnly, uuid } from '../lib/validation.js';

let io; // stays empty in tests, then the emit functions just do nothing

const joinSchema = z.object({ doctorId: uuid, date: dateOnly });
const queueRoom = (doctorId, date) => `queue:${doctorId}:${date}`;
const userRoom = (userId) => `user:${userId}`;

export function initIo(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' },
  });

  // same JWT as the REST api
  io.use((socket, next) => {
    try {
      socket.data.user = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    // private room, used for personal notifications
    socket.join(userRoom(socket.data.user.id));

    socket.on('queue:join', (data) => {
      const parsed = joinSchema.safeParse(data);
      if (parsed.success) socket.join(queueRoom(parsed.data.doctorId, parsed.data.date));
    });
    socket.on('queue:leave', (data) => {
      const parsed = joinSchema.safeParse(data);
      if (parsed.success) socket.leave(queueRoom(parsed.data.doctorId, parsed.data.date));
    });
  });
  return io;
}

// rooms: only people watching this doctor's queue today get the message
export function emitQueue(doctorId, date, payload) {
  io?.to(queueRoom(doctorId, date)).emit('queue:update', payload);
}

export function emitToUser(userId, event, payload) {
  io?.to(userRoom(userId)).emit(event, payload);
}
