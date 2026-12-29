import { prisma } from '../../db.js';
import { httpError } from '../../lib/httpError.js';
import { dayRange, weekdayOf } from '../../lib/time.js';
import { buildSlots, FREE_STATUSES } from './slots.js';

export async function listDoctors({ branchId }) {
  const activeHere = { isActive: true, ...(branchId && { branchId }) };
  const doctors = await prisma.doctorProfile.findMany({
    where: { availabilities: { some: activeHere } },
    select: {
      id: true,
      specialty: true,
      user: { select: { name: true } },
      availabilities: {
        where: activeHere,
        orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
        select: { id: true, branchId: true, weekday: true, startTime: true, endTime: true, slotMinutes: true },
      },
    },
    orderBy: { user: { name: 'asc' } },
  });
  return doctors.map(({ user, ...d }) => ({ ...d, name: user.name }));
}

export async function getSlots(doctorId, { date, branchId }) {
  const doctor = await prisma.doctorProfile.findUnique({ where: { id: doctorId }, select: { id: true } });
  if (!doctor) throw httpError(404, 'Doctor not found');

  const [windows, taken] = await Promise.all([
    prisma.doctorAvailability.findMany({
      where: { doctorId, weekday: weekdayOf(date), isActive: true, ...(branchId && { branchId }) },
      orderBy: { startTime: 'asc' },
    }),
    prisma.appointment.findMany({
      where: { doctorId, scheduledStart: dayRange(date), status: { notIn: FREE_STATUSES } },
      select: { scheduledStart: true },
    }),
  ]);

  const takenTimes = new Set(taken.map((a) => a.scheduledStart.getTime()));
  const now = new Date();
  return windows
    .flatMap((w) => buildSlots(w, date))
    .map((s) => ({ ...s, available: s.start > now && !takenTimes.has(s.start.getTime()) }));
}
