/**
 * The time a reminder before a visit rings (the storm visit-reminder-push): a visit's day and hour are those of its place, read in
 * the time zone the server located for it; Akoste's own zone when none was located.
 */
export const DEFAULT_REMINDER_ZONE = 'Europe/Paris';

/** What one reminder rings for: its visit's day, its hour and how long before. Rung once; changed, it rings again. */
export function ringOf(visit: { day: string; time: string }, minutes: number): string {
  return `${visit.day}T${visit.time.slice(0, 5)}/${minutes}`;
}

/** How many minutes a zone is ahead of UTC at an instant. Throws on a zone the runtime does not know. */
function offsetAt(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(ms));
  const n = (type: string) => Number(parts.find(p => p.type === type)!.value);
  const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return Math.round((wall - Math.floor(ms / 1000) * 1000) / 60_000);
}

/**
 * The instant a day and an hour on the wall clocks of a zone stand for: `2027-07-11` at `10:00` in Europe/Paris is 08:00 UTC in
 * summer. A zone the runtime does not know is read as Akoste's.
 */
export function instantOf(day: string, time: string, zone: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  const at = (z: string) => {
    const first = wall - offsetAt(wall, z) * 60_000;
    return new Date(wall - offsetAt(first, z) * 60_000);
  };
  try {
    return at(zone);
  } catch {
    return at(DEFAULT_REMINDER_ZONE);
  }
}
