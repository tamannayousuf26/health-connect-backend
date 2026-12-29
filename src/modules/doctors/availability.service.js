import { prisma } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { httpError } from '../../lib/httpError.js';
import { dhakaDate, weekdayOf } from '../../lib/time.js';
import { emitToUser } from '../../realtime/io.js';
import { buildSlots } from './slots.js';

const pick = ({ startTime, endTime, slotMinutes, isActive }) => ({ startTime, endTime, slotMinutes, isActive });

async function assertCanManage(user, doctorId) {
  if (user.role === 'admin') return;
  const own = await prisma.doctorProfile.findFirst({ where: { id: doctorId, userId: user.id }, select: { id: true } });
  if (!own) throw httpError(403, 'You can only change your own schedule');
}

export async function listAvailability(user, doctorId) {
  await assertCanManage(user, doctorId);
  return prisma.doctorAvailability.findMany({
    where: { doctorId },
    include: { branch: { select: { name: true } } },
    orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
  });
}

function formatDhaka(date) {
  return date.toLocaleString('en-GB', {
    timeZone: 'Asia/Dhaka',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

// One change here does everything reception used to do by phone:
// find the affected patients, free their slots and tell each of them.
export async function updateAvailability(user, doctorId, slotId, changes) {
  await assertCanManage(user, doctorId);

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      // lock all windows of this doctor. Bookings take a share lock on the same
      // rows, so nobody can book into the old schedule while we change it.
      await tx.$queryRaw`SELECT id FROM doctor_availability WHERE doctor_id = ${doctorId}::uuid ORDER BY id FOR UPDATE`;

      const before = await tx.doctorAvailability.findFirst({ where: { id: slotId, doctorId } });
      if (!before) throw httpError(404, 'Schedule not found');

      const after = { ...before, ...changes };
      // "HH:mm" strings sort the same way as times
      if (after.startTime >= after.endTime) throw httpError(422, 'End time must be after start time');

      if (after.isActive) {
        const overlap = await tx.doctorAvailability.findFirst({
          where: {
            doctorId,
            weekday: before.weekday,
            isActive: true,
            id: { not: slotId },
            startTime: { lt: after.endTime },
            endTime: { gt: after.startTime },
          },
        });
        if (overlap) throw httpError(409, 'This overlaps another schedule on the same day');
      }

      const availability = await tx.doctorAvailability.update({ where: { id: slotId }, data: changes });

      const upcoming = await tx.appointment.findMany({
        where: { doctorId, branchId: before.branchId, status: 'booked', scheduledStart: { gt: new Date() } },
        include: { doctor: { select: { user: { select: { name: true } } } } },
      });
      // affected = was a slot in the old schedule, but is not exactly a slot in the new one
      const fits = (schedule, a, date) =>
        buildSlots(schedule, date).some((s) => +s.start === +a.scheduledStart && +s.end === +a.scheduledEnd);
      const affected = upcoming.filter((a) => {
        const date = dhakaDate(a.scheduledStart);
        if (weekdayOf(date) !== before.weekday || !fits(before, a, date)) return false;
        return !after.isActive || !fits(after, a, date);
      });

      await writeAudit(tx, {
        actorId: user.id,
        entity: 'doctor_availability',
        entityId: slotId,
        action: 'schedule_changed',
        oldValue: pick(before),
        newValue: pick(after),
      });

      if (affected.length === 0) return { availability, notifications: [] };

      await tx.appointment.updateMany({
        where: { id: { in: affected.map((a) => a.id) } },
        data: { status: 'needs_reschedule' },
      });
      await tx.auditLog.createMany({
        data: affected.map((a) => ({
          actorId: user.id,
          entity: 'appointment',
          entityId: a.id,
          action: 'needs_reschedule',
          oldValue: { status: 'booked' },
          newValue: { status: 'needs_reschedule' },
        })),
      });
      const notifications = await tx.notification.createManyAndReturn({
        data: affected.map((a) => ({
          userId: a.patientId,
          title: 'Please pick a new time',
          message: `${a.doctor.user.name} changed the schedule, so your appointment on ${formatDhaka(a.scheduledStart)} can't go ahead.`,
        })),
      });
      return { availability, notifications };
    });
  } catch (e) {
    if (e.code === 'P2002') throw httpError(409, 'Another schedule already starts at this time');
    throw e;
  }

  // only after everything is saved
  for (const n of result.notifications) emitToUser(n.userId, 'notification:new', n);
  return { availability: result.availability, affectedCount: result.notifications.length };
}
