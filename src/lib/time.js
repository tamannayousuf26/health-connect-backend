// All clinics are in Bangladesh. Dhaka is always UTC+6 (no daylight saving),
// so a fixed offset is safe.
const OFFSET = '+06:00';
const OFFSET_MS = 6 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

// Date -> "2026-01-31" in Dhaka
export function dhakaDate(date = new Date()) {
  return new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

// ("2026-01-31", "09:00") -> Date
export function dhakaTime(dateStr, time) {
  return new Date(`${dateStr}T${time}:00${OFFSET}`);
}

// 0 = Sunday ... 6 = Saturday
export function weekdayOf(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

export function computeEnd(start, minutes) {
  return new Date(start.getTime() + minutes * MINUTE_MS);
}

// start and end of one Dhaka day, for "today's appointments" queries
export function dayRange(dateStr) {
  const start = dhakaTime(dateStr, '00:00');
  return { gte: start, lt: computeEnd(start, 24 * 60) };
}
