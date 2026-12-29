import { computeEnd, dhakaTime } from '../../lib/time.js';

// these statuses do not hold a slot, same list as the uq_active_slot index
export const FREE_STATUSES = ['cancelled', 'no_show', 'needs_reschedule'];

// cut one availability window into slots, e.g. 09:00-10:00 / 20 min -> 3 slots
export function buildSlots(availability, dateStr) {
  const windowEnd = dhakaTime(dateStr, availability.endTime);
  const slots = [];
  let start = dhakaTime(dateStr, availability.startTime);

  while (computeEnd(start, availability.slotMinutes) <= windowEnd) {
    const end = computeEnd(start, availability.slotMinutes);
    slots.push({ start, end, branchId: availability.branchId });
    start = end;
  }
  return slots;
}
