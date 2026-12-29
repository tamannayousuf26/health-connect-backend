import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app.js';
import { prisma } from '../src/db.js';
import { auth, makeClinic, resetDb, tomorrow, tomorrowAt } from './helpers.js';

let clinic;
beforeEach(async () => {
  await resetDb();
  clinic = await makeClinic();
});

const book = (patient, time = '09:00', extra = {}) =>
  request(app)
    .post('/api/appointments')
    .set(auth(patient))
    .send({ doctorId: clinic.doctor.id, branchId: clinic.branch.id, scheduledStart: tomorrowAt(time), ...extra });

describe('no double booking', () => {
  it('allows only one booking for the same slot under race', async () => {
    const [a, b] = await Promise.all([book(clinic.patient1), book(clinic.patient2)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await prisma.appointment.count()).toBe(1);
  });

  it('still has one winner when 20 requests come together', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => book(i % 2 ? clinic.patient1 : clinic.patient2)),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(19);
  });

  it('lets another patient book a cancelled slot', async () => {
    const first = await book(clinic.patient1);
    await request(app).post(`/api/appointments/${first.body.appointment.id}/cancel`).set(auth(clinic.patient1)).expect(200);
    await book(clinic.patient2).expect(201);
  });

  it('shows a booked slot as not available', async () => {
    await book(clinic.patient1).expect(201);
    const { body } = await request(app)
      .get(`/api/doctors/${clinic.doctor.id}/slots?date=${tomorrow()}`)
      .set(auth(clinic.patient2))
      .expect(200);
    expect(body.slots).toHaveLength(9);
    expect(body.slots.filter((s) => !s.available).map((s) => s.start)).toEqual([tomorrowAt('09:00')]);
  });
});

describe('validation', () => {
  it('rejects a missing or invalid start time', async () => {
    await book(clinic.patient1, '09:00', { scheduledStart: undefined }).expect(400);
    const res = await book(clinic.patient1, '09:00', { scheduledStart: 'tomorrow' }).expect(400);
    expect(res.body.fields).toHaveProperty('scheduledStart');
  });

  it.each(['08:40', '09:10', '12:00'])('rejects %s, it is not a slot of this doctor', async (time) => {
    await book(clinic.patient1, time).expect(422);
  });

  it('rejects a time in the past', async () => {
    await book(clinic.patient1, '09:00', { scheduledStart: '2020-01-01T09:00:00+06:00' }).expect(422);
  });
});

it("does not let a patient cancel someone else's appointment", async () => {
  const { body } = await book(clinic.patient1);
  await request(app).post(`/api/appointments/${body.appointment.id}/cancel`).set(auth(clinic.patient2)).expect(404);
});

it('writes an audit log for booking and cancelling', async () => {
  const { body } = await book(clinic.patient1);
  await request(app).post(`/api/appointments/${body.appointment.id}/cancel`).set(auth(clinic.patient1));

  const logs = await prisma.auditLog.findMany({ where: { entityId: body.appointment.id }, orderBy: { createdAt: 'asc' } });
  expect(logs).toMatchObject([
    { action: 'booked', actorId: clinic.patient1.id, entity: 'appointment', newValue: { status: 'booked' } },
    { action: 'cancelled', actorId: clinic.patient1.id, oldValue: { status: 'booked' }, newValue: { status: 'cancelled' } },
  ]);
});
