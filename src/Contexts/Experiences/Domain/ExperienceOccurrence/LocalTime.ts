import { isCalendarDay, minutesOf } from '@Contexts/Experiences/Domain/Experience/OpeningHoursRules';

const DAY_MS = 86_400_000;

/** A local date-time of a place, `YYYY-MM-DDTHH:MM`: its day and its time of the day; null when it is not one. */
export function localDateTimeOf(raw: unknown): { day: string; time: string } | null {
  if (typeof raw !== 'string' || raw.length !== 16 || raw[10] !== 'T') return null;
  const day = raw.slice(0, 10);
  const time = raw.slice(11);
  return isCalendarDay(day) && minutesOf(time) !== null ? { day, time } : null;
}

/** The day `days` days after `day`, both `YYYY-MM-DD`. */
export function addDays(day: string, days: number): string {
  return new Date(new Date(`${day}T00:00:00.000Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The moment a day's wall-clock time is in a zone: `day` (YYYY-MM-DD) at `time` (HH:MM) as read on a clock in `zone`, as an instant. A
 * time a change of the clocks skips is read an hour later; one it repeats, the second time (the later instant). Listings reads its
 * arrival hours the same way; contexts stay apart, so the rule is written here too.
 */
export function instantIn(zone: string, day: string, time: string): Date {
  const asUtc = new Date(`${day}T${time}:00.000Z`);
  const offsetAt = (instant: Date): number => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
        .formatToParts(instant)
        .map(part => [part.type, part.value]),
    );
    const wall = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    return wall - instant.getTime();
  };
  const first = new Date(asUtc.getTime() - offsetAt(asUtc));
  const second = new Date(asUtc.getTime() - offsetAt(first));
  return offsetAt(first) === offsetAt(second) ? first : new Date(Math.max(first.getTime(), second.getTime()));
}
