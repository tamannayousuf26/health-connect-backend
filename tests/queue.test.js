import http from 'node:http';
import { io as connect } from 'socket.io-client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app.js';
import { prisma } from '../src/db.js';
import { dhakaDate } from '../src/lib/time.js';
import { initIo } from '../src/realtime/io.js';
import { auth, makeClinic, makeTodayAppointment, makeUser, resetDb } from './helpers.js';

let clinic;
beforeEach(async () => {
  await resetDb();
  clinic = await makeClinic();
});

const makeAppointments = (count) =>
  Promise.all(Array.from({ length: count }, (_, i) => makeTodayAppointment(clinic, clinic.patient1, i * 20)));
const checkIn = (appointment, user = clinic.reception) =>
  request(app).post(`/api/appointments/${appointment.id}/check-in`).set(auth(user));
const advance = (user = clinic.doctorUser) =>
  request(app).post(`/api/queue/${clinic.doctor.id}/advance`).set(auth(user));

describe('serial numbers', () => {
  it('gives 1, 2, 3 in order', async () => {
    const serials = [];
    for (const a of await makeAppointments(3)) serials.push((await checkIn(a)).body.appointment.serialNumber);
    expect(serials).toEqual([1, 2, 3]);
  });

  it('gives no duplicates when 10 patients check in together', async () => {
    const results = await Promise.all((await makeAppointments(10)).map((a) => checkIn(a)));
    const serials = results.map((r) => r.body.appointment.serialNumber).sort((a, b) => a - b);
    expect(serials).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('does not waste a number when reception clicks twice', async () => {
    const [first, second] = await makeAppointments(2);
    const statuses = (await Promise.all([checkIn(first), checkIn(first)])).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 409]);
    // the failed click was rolled back, so the next patient is 2 and not 3
    expect((await checkIn(second)).body.appointment.serialNumber).toBe(2);
  });
});

describe('calling the next patient', () => {
  it('moves patients through the queue without changing new serials', async () => {
    const [a, b, c] = await makeAppointments(3);
    await checkIn(a);
    await checkIn(b);

    expect((await advance()).body).toMatchObject({ nowServing: 1, waiting: [2] });
    expect((await advance()).body).toMatchObject({ nowServing: 2, waiting: [] });
    expect((await checkIn(c)).body.appointment.serialNumber).toBe(3);

    expect((await prisma.appointment.findUnique({ where: { id: a.id } })).status).toBe('completed');
    expect((await prisma.appointment.findUnique({ where: { id: b.id } })).status).toBe('in_consultation');
  });

  it('says so when nobody is waiting', async () => {
    await advance().expect(409);
  });

  it('is only for the doctor of this queue', async () => {
    await advance(clinic.patient1).expect(403);
    const otherUser = await makeUser('doctor2', 'doctor');
    await prisma.doctorProfile.create({ data: { userId: otherUser.id, specialty: 'Dermatology' } });
    await advance(otherUser).expect(403);
  });

  it('writes an audit log with old and new status', async () => {
    const [a] = await makeAppointments(1);
    await checkIn(a);
    await advance();
    const log = await prisma.auditLog.findFirst({ where: { entityId: a.id, action: 'in_consultation' } });
    expect(log).toMatchObject({
      actorId: clinic.doctorUser.id,
      oldValue: { status: 'checked_in' },
      newValue: { status: 'in_consultation' },
    });
  });
});

it('pushes the new numbers to a patient who is watching', async () => {
  const [a] = await makeAppointments(1);
  await checkIn(a);

  const server = http.createServer(app);
  const io = initIo(server);
  await new Promise((resolve) => server.listen(0, resolve));
  const socket = connect(`http://localhost:${server.address().port}`, {
    auth: { token: auth(clinic.patient1).Authorization.slice(7) },
  });
  try {
    await new Promise((resolve, reject) => socket.on('connect', resolve).on('connect_error', reject));
    socket.emit('queue:join', { doctorId: clinic.doctor.id, date: dhakaDate() });
    // wait until the server really put us in the room
    await expect.poll(() => io.sockets.adapter.rooms.size).toBe(3); // own id, user room, queue room

    const update = new Promise((resolve) => socket.once('queue:update', resolve));
    await advance().expect(200);
    expect(await update).toMatchObject({ nowServing: 1, waiting: [] });
  } finally {
    socket.close();
    await io.close();
  }
});
