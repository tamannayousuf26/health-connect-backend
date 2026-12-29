import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import app from '../src/app.js';
import { prisma } from '../src/db.js';
import { weekdayOf } from '../src/lib/time.js';
import { auth, makeClinic, resetDb, tomorrow, tomorrowAt } from './helpers.js';

let clinic;
let slotId;
beforeEach(async () => {
  await resetDb();
  clinic = await makeClinic();
  slotId = (await prisma.doctorAvailability.findFirst({ where: { weekday: weekdayOf(tomorrow()) } })).id;
});

const book = (patient, time) =>
  request(app)
    .post('/api/appointments')
    .set(auth(patient))
    .send({ doctorId: clinic.doctor.id, branchId: clinic.branch.id, scheduledStart: tomorrowAt(time) });
const change = (body, user = clinic.doctorUser) =>
  request(app).patch(`/api/doctors/${clinic.doctor.id}/availability/${slotId}`).set(auth(user)).send(body);

it('notifies only the patients who no longer fit', async () => {
  const early = (await book(clinic.patient1, '09:00')).body.appointment;
  const late = (await book(clinic.patient2, '11:00')).body.appointment;

  const { body } = await change({ startTime: '10:00' }).expect(200);
  expect(body.affectedCount).toBe(1);

  const status = async (a) => (await prisma.appointment.findUnique({ where: { id: a.id } })).status;
  expect(await status(early)).toBe('needs_reschedule');
  expect(await status(late)).toBe('booked');
  expect(await prisma.notification.findMany()).toMatchObject([{ userId: clinic.patient1.id }]);
});

it('never leaves a booking on a closed day, even under race', async () => {
  await Promise.all([
    book(clinic.patient1, '09:00'),
    book(clinic.patient2, '09:20'),
    change({ isActive: false }),
    book(clinic.patient1, '09:40'),
    book(clinic.patient2, '10:00'),
  ]);
  expect(await prisma.appointment.count({ where: { status: 'booked' } })).toBe(0);
});

it('rejects a wrong schedule and other users', async () => {
  await change({ startTime: '13:00' }).expect(422);
  await change({ startTime: '9am' }).expect(400);
  await change({ isActive: false }, clinic.patient1).expect(403);
});
