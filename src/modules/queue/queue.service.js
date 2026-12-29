import { prisma } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { httpError } from '../../lib/httpError.js';
import { dayRange, dhakaDate } from '../../lib/time.js';
import { emitQueue } from '../../realtime/io.js';
import { staffBranchId } from '../appointments/appointments.service.js';

// find the appointment and make sure this staff member may touch it
async function findForStaff(user, id) {
  const appointment = await prisma.appointment.findUnique({ where: { id } });
  if (!appointment) throw httpError(404, 'Appointment not found');

  const ownBranch = await staffBranchId(user);
  if (ownBranch && ownBranch !== appointment.branchId) {
    throw httpError(403, 'This appointment is in another branch');
  }
  return appointment;
}

// What everybody in the queue may see. Only numbers, no patient names.
export async function getSnapshot(doctorId, date) {
  const [state, waiting] = await Promise.all([
    prisma.queueState.findUnique({
      where: { doctorId_businessDate: { doctorId, businessDate: new Date(date) } },
    }),
    prisma.appointment.findMany({
      where: { doctorId, scheduledStart: dayRange(date), status: 'checked_in' },
      select: { serialNumber: true, scheduledStart: true, scheduledEnd: true },
      orderBy: { serialNumber: 'asc' },
    }),
  ]);
  const first = waiting[0];
  return {
    doctorId,
    date,
    nowServing: state?.nowServing || null, // null = nobody is with the doctor
    waiting: waiting.map((a) => a.serialNumber),
    slotMinutes: first ? Math.round((first.scheduledEnd - first.scheduledStart) / 60000) : null,
  };
}

// Call this after the transaction is saved. If the push fails the change is
// still good, so we only log it.
async function broadcastQueue(doctorId, date) {
  try {
    emitQueue(doctorId, date, await getSnapshot(doctorId, date));
  } catch (e) {
    console.error('Queue broadcast failed:', e.message);
  }
}

// the list with names, only for the doctor and staff
export async function listQueuePatients(user, doctorId, date) {
  if (user.role === 'doctor') await assertOwnQueue(user, doctorId);
  const branchId = user.role === 'receptionist' ? await staffBranchId(user) : undefined;
  return prisma.appointment.findMany({
    where: { doctorId, branchId, scheduledStart: dayRange(date), serialNumber: { not: null } },
    select: {
      id: true,
      serialNumber: true,
      status: true,
      scheduledStart: true,
      patient: { select: { name: true, phone: true } },
    },
    orderBy: { serialNumber: 'asc' },
  });
}

async function assertOwnQueue(user, doctorId) {
  const own = await prisma.doctorProfile.findFirst({ where: { id: doctorId, userId: user.id }, select: { id: true } });
  if (!own) throw httpError(403, 'This is not your queue');
}

export async function advanceQueue(user, doctorId) {
  await assertOwnQueue(user, doctorId);
  const date = dhakaDate();

  await prisma.$transaction(async (tx) => {
    // lock first, so a double click waits here and can't call the same patient twice
    await lockQueue(tx, doctorId, date);

    const today = { doctorId, scheduledStart: dayRange(date) };
    const current = await tx.appointment.findFirst({ where: { ...today, status: 'in_consultation' } });
    const next = await tx.appointment.findFirst({
      where: { ...today, status: 'checked_in' },
      orderBy: { serialNumber: 'asc' },
    });
    if (!current && !next) throw httpError(409, 'No patients are waiting');

    const steps = [
      [current, 'completed'],
      [next, 'in_consultation'],
    ];
    for (const [appointment, status] of steps) {
      if (!appointment) continue;
      await tx.appointment.update({ where: { id: appointment.id }, data: { status } });
      await writeAudit(tx, {
        actorId: user.id,
        entity: 'appointment',
        entityId: appointment.id,
        action: status,
        oldValue: { status: appointment.status },
        newValue: { status },
      });
    }
    await tx.queueState.update({
      where: { doctorId_businessDate: { doctorId, businessDate: new Date(date) } },
      data: { nowServing: next?.serialNumber ?? 0 },
    });
  });

  await broadcastQueue(doctorId, date);
  return getSnapshot(doctorId, date);
}

export async function checkIn(user, appointmentId) {
  const appointment = await findForStaff(user, appointmentId);
  const date = dhakaDate(appointment.scheduledStart);
  if (date !== dhakaDate()) throw httpError(422, 'Only appointments for today can be checked in');

  const updated = await prisma.$transaction(async (tx) => {
    // One statement, so postgres makes parallel check-ins wait for each other.
    // MAX(serial) + 1 could give two patients the same number.
    const [{ serial }] = await tx.$queryRaw`
      INSERT INTO queue_state (doctor_id, business_date, last_serial, updated_at)
      VALUES (${appointment.doctorId}::uuid, ${date}::date, 1, now())
      ON CONFLICT (doctor_id, business_date)
      DO UPDATE SET last_serial = queue_state.last_serial + 1, updated_at = now()
      RETURNING last_serial AS serial`;

    // Only a booked appointment can check in. If someone clicked twice, count
    // is 0, we throw, and the serial above is rolled back too.
    const { count } = await tx.appointment.updateMany({
      where: { id: appointmentId, status: 'booked' },
      data: { status: 'checked_in', serialNumber: serial },
    });
    if (count === 0) throw httpError(409, 'This appointment is already checked in or closed');

    await writeAudit(tx, {
      actorId: user.id,
      entity: 'appointment',
      entityId: appointmentId,
      action: 'checked_in',
      oldValue: { status: 'booked' },
      newValue: { status: 'checked_in', serialNumber: serial },
    });
    return tx.appointment.findUnique({ where: { id: appointmentId } });
  });

  await broadcastQueue(updated.doctorId, dhakaDate(updated.scheduledStart));
  return updated;
}

export async function markNoShow(user, appointmentId) {
  const appointment = await findForStaff(user, appointmentId);
  if (appointment.scheduledStart > new Date() && appointment.status === 'booked') {
    throw httpError(422, 'The appointment time has not come yet');
  }

  const updated = await prisma.$transaction(async (tx) => {
    // same lock the doctor's "next" button takes, so they can't both use this patient
    await lockQueue(tx, appointment.doctorId, dhakaDate(appointment.scheduledStart));

    const { count } = await tx.appointment.updateMany({
      where: { id: appointmentId, status: appointment.status, AND: { status: { in: ['booked', 'checked_in'] } } },
      data: { status: 'no_show' },
    });
    if (count === 0) throw httpError(409, 'This appointment can not be marked as no-show');

    await writeAudit(tx, {
      actorId: user.id,
      entity: 'appointment',
      entityId: appointmentId,
      action: 'no_show',
      oldValue: { status: appointment.status },
      newValue: { status: 'no_show' },
    });
    return tx.appointment.findUnique({ where: { id: appointmentId } });
  });

  await broadcastQueue(updated.doctorId, dhakaDate(updated.scheduledStart));
  return updated;
}

function lockQueue(tx, doctorId, date) {
  return tx.$queryRaw`
    SELECT now_serving AS "nowServing" FROM queue_state
    WHERE doctor_id = ${doctorId}::uuid AND business_date = ${date}::date
    FOR UPDATE`;
}
