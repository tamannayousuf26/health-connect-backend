import { prisma } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { httpError } from '../../lib/httpError.js';
import { dayRange, dhakaDate, weekdayOf } from '../../lib/time.js';
import { buildSlots } from '../doctors/slots.js';

const details = {
  id: true,
  scheduledStart: true,
  scheduledEnd: true,
  status: true,
  serialNumber: true,
  patient: { select: { id: true, name: true, phone: true } },
  doctor: { select: { id: true, specialty: true, user: { select: { name: true } } } },
  branch: { select: { id: true, name: true } },
};

// receptionists only work with their own branch, admins see everything
export async function staffBranchId(user) {
  if (user.role === 'admin') return undefined;
  const staff = await prisma.user.findUnique({ where: { id: user.id }, select: { branchId: true } });
  if (!staff?.branchId) throw httpError(403, 'Your account has no branch yet');
  return staff.branchId;
}

async function resolvePatientId(user, input) {
  if (user.role === 'patient') return user.id;

  if (!input.patientId) throw httpError(400, 'Choose a patient');
  if ((await staffBranchId(user)) !== input.branchId) {
    throw httpError(403, 'You can only book for your own branch');
  }
  const patient = await prisma.user.findFirst({
    where: { id: input.patientId, role: 'patient' },
    select: { id: true },
  });
  if (!patient) throw httpError(404, 'Patient not found');
  return patient.id;
}

export async function bookAppointment(user, input) {
  const { doctorId, branchId, scheduledStart } = input;
  if (scheduledStart <= new Date()) throw httpError(422, 'This time has already passed');

  const patientId = await resolvePatientId(user, input);
  const date = dhakaDate(scheduledStart);

  try {
    return await prisma.$transaction(async (tx) => {
      // FOR SHARE: the doctor can't change this schedule until our booking is
      // saved, so a booking never lands on a slot that was just removed
      const windows = await tx.$queryRaw`
        SELECT branch_id AS "branchId", start_time AS "startTime",
               end_time AS "endTime", slot_minutes AS "slotMinutes"
        FROM doctor_availability
        WHERE doctor_id = ${doctorId}::uuid AND branch_id = ${branchId}::uuid
          AND weekday = ${weekdayOf(date)} AND is_active
        FOR SHARE`;
      const slot = windows
        .flatMap((w) => buildSlots(w, date))
        .find((s) => s.start.getTime() === scheduledStart.getTime());
      if (!slot) throw httpError(422, 'The doctor is not available at this time');

      // No "is it free?" check on purpose. Two requests could both read "free".
      // The unique index in the database decides who wins.
      const appointment = await tx.appointment.create({
        data: { doctorId, patientId, branchId, scheduledStart, scheduledEnd: slot.end },
        select: details,
      });
      await writeAudit(tx, {
        actorId: user.id,
        entity: 'appointment',
        entityId: appointment.id,
        action: 'booked',
        newValue: { status: 'booked', doctorId, scheduledStart },
      });
      return appointment;
    });
  } catch (e) {
    // unique violation: prisma gives P2002, raw postgres gives 23505
    if (e.code === 'P2002' || e.code === '23505' || e?.meta?.code === '23505') {
      throw httpError(409, 'That slot was just taken.');
    }
    throw e;
  }
}

export function listMine(patientId) {
  return prisma.appointment.findMany({
    where: { patientId },
    select: details,
    orderBy: { scheduledStart: 'desc' },
    take: 50,
  });
}

export async function listForStaff(user, { date, branchId, search }) {
  const ownBranch = await staffBranchId(user);
  return prisma.appointment.findMany({
    where: {
      scheduledStart: dayRange(date || dhakaDate()),
      branchId: ownBranch || branchId,
      ...(search && {
        patient: {
          OR: [{ name: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }],
        },
      }),
    },
    select: details,
    orderBy: { scheduledStart: 'asc' },
  });
}

export async function cancelAppointment(user, id) {
  const appointment = await prisma.appointment.findUnique({ where: { id } });
  if (!appointment) throw httpError(404, 'Appointment not found');

  if (user.role === 'patient') {
    // 404 and not 403, so patients can't find out which ids exist
    if (appointment.patientId !== user.id) throw httpError(404, 'Appointment not found');
  } else {
    const ownBranch = await staffBranchId(user);
    if (ownBranch && ownBranch !== appointment.branchId) {
      throw httpError(403, 'This appointment is in another branch');
    }
  }

  return prisma.$transaction(async (tx) => {
    // status is checked again inside the update, in case it changed meanwhile
    const { count } = await tx.appointment.updateMany({
      where: { id, status: { in: ['booked', 'needs_reschedule'] } },
      data: { status: 'cancelled' },
    });
    if (count === 0) throw httpError(409, 'This appointment can no longer be cancelled');

    await writeAudit(tx, {
      actorId: user.id,
      entity: 'appointment',
      entityId: id,
      action: 'cancelled',
      oldValue: { status: appointment.status },
      newValue: { status: 'cancelled' },
    });
    return tx.appointment.findUnique({ where: { id }, select: details });
  });
}
