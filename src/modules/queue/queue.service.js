import { prisma } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { httpError } from '../../lib/httpError.js';
import { dhakaDate } from '../../lib/time.js';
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

export async function checkIn(user, appointmentId) {
  const appointment = await findForStaff(user, appointmentId);
  const date = dhakaDate(appointment.scheduledStart);
  if (date !== dhakaDate()) throw httpError(422, 'Only appointments for today can be checked in');

  return prisma.$transaction(async (tx) => {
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
}

export async function markNoShow(user, appointmentId) {
  const appointment = await findForStaff(user, appointmentId);
  if (appointment.scheduledStart > new Date() && appointment.status === 'booked') {
    throw httpError(422, 'The appointment time has not come yet');
  }

  return prisma.$transaction(async (tx) => {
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
}

function lockQueue(tx, doctorId, date) {
  return tx.$queryRaw`
    SELECT now_serving AS "nowServing" FROM queue_state
    WHERE doctor_id = ${doctorId}::uuid AND business_date = ${date}::date
    FOR UPDATE`;
}
