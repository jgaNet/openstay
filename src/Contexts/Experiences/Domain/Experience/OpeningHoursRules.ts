import { IResult, Result } from '@Architecture/Domain';

import { BestTime, CROWD_LEVELS, OpeningHours, TimeRange, WEEKDAYS, Weekday } from './DTOs';
import { InvalidBestTimes, InvalidClosedDates, InvalidOpeningHours } from './ExperienceExceptions';

export const RANGES_A_DAY_MAX = 6;
export const CLOSED_DATES_MAX = 366;
export const BEST_TIMES_MAX = 24;

/** The minutes since midnight of a time of the day `HH:MM`, `24:00` when `endOfDay` allows it; null for anything else. */
export function minutesOf(raw: unknown, endOfDay = false): number | null {
  if (typeof raw !== 'string') return null;
  if (endOfDay && raw === '24:00') return 24 * 60;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Whether the text is a day of the calendar, `YYYY-MM-DD`, that exists (no 31 June, no 29 February of a common year). */
export function isCalendarDay(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const day = new Date(`${raw}T00:00:00.000Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === raw;
}

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw);

/** A range of the day, `from` before `to`, `to` by 24:00; null when it is not one. */
function rangeOf(raw: unknown): (TimeRange & { start: number; end: number }) | null {
  if (!isRecord(raw)) return null;
  const start = minutesOf(raw.from);
  const end = minutesOf(raw.to, true);
  if (start === null || end === null || end <= start) return null;
  return { from: raw.from as string, to: raw.to as string, start, end };
}

/**
 * The opening hours of a permanent experience (the experience-catalog storm), each value checked: a week of days among mon to sun (a day
 * left out is closed), each with at most six ranges `HH:MM`–`HH:MM` in the time zone of its place, ending after they start and by 24:00
 * (never past midnight), not overlapping, kept in the order of the day; and the dates it is closed, at most 366 distinct days, kept in
 * the order of the calendar. A week with no range and no closed date clears the opening hours (null); closed dates with no range at all
 * close nothing that is open, and are refused.
 */
export function checkOpeningHours(raw: { week: unknown; closedDates?: unknown }): IResult<OpeningHours | null> {
  if (!isRecord(raw.week)) return Result.fail(new InvalidOpeningHours('the week is an object of days', raw.week));
  const week = Object.fromEntries(WEEKDAYS.map(day => [day, [] as TimeRange[]])) as Record<Weekday, TimeRange[]>;
  for (const [day, given] of Object.entries(raw.week)) {
    if (!WEEKDAYS.includes(day as Weekday)) return Result.fail(new InvalidOpeningHours('an unknown day', day));
    if (!Array.isArray(given))
      return Result.fail(new InvalidOpeningHours('a day is a list of ranges', { [day]: given }));
    if (given.length > RANGES_A_DAY_MAX) {
      return Result.fail(new InvalidOpeningHours('more than six ranges a day', { [day]: given }));
    }
    const ranges = given.map(rangeOf);
    if (ranges.some(range => range === null)) {
      return Result.fail(new InvalidOpeningHours('a range is HH:MM to a later HH:MM, by 24:00', { [day]: given }));
    }
    const sorted = (ranges as (TimeRange & { start: number; end: number })[]).sort((a, b) => a.start - b.start);
    if (sorted.some((range, index) => index > 0 && range.start < sorted[index - 1].end)) {
      return Result.fail(new InvalidOpeningHours('the ranges of a day overlap', { [day]: given }));
    }
    week[day as Weekday] = sorted.map(({ from, to }) => ({ from, to }));
  }

  const given = raw.closedDates ?? [];
  if (!Array.isArray(given)) return Result.fail(new InvalidClosedDates('a list of days', given));
  if (given.length > CLOSED_DATES_MAX) return Result.fail(new InvalidClosedDates('more than 366 days', given.length));
  const wrong = given.find(day => !isCalendarDay(day));
  if (wrong !== undefined) return Result.fail(new InvalidClosedDates('a day is YYYY-MM-DD', wrong));
  const closedDates = [...(given as string[])].sort();
  if (new Set(closedDates).size !== closedDates.length) {
    return Result.fail(new InvalidClosedDates('a day is given twice', given));
  }

  const open = WEEKDAYS.some(day => week[day].length > 0);
  if (!open && closedDates.length === 0) return Result.ok(null);
  if (!open) return Result.fail(new InvalidOpeningHours('closed dates with no range open', raw.week));
  return Result.ok({ week, closedDates });
}

/**
 * The best times to visit (the experience-catalog storm), each value checked: at most 24, each for the whole year (`months` left out or
 * null) or for distinct months from 1 to 12 (kept in their order), a range `HH:MM`–`HH:MM` of the day ending after it starts and by
 * 24:00, and a crowd of quiet, moderate or busy, as the organiser expects it. None clears them.
 */
export function checkBestTimes(raw: unknown): IResult<BestTime[]> {
  if (!Array.isArray(raw)) return Result.fail(new InvalidBestTimes('a list of times', raw));
  if (raw.length > BEST_TIMES_MAX) return Result.fail(new InvalidBestTimes('more than 24 times', raw.length));
  const times: BestTime[] = [];
  for (const given of raw) {
    const range = rangeOf(given);
    if (range === null) return Result.fail(new InvalidBestTimes('a range is HH:MM to a later HH:MM, by 24:00', given));
    const { months: rawMonths, crowd } = given as Record<string, unknown>;
    const level = CROWD_LEVELS.find(each => each === crowd);
    if (!level) return Result.fail(new InvalidBestTimes('the crowd is quiet, moderate or busy', given));
    let months: number[] | null = null;
    if (rawMonths !== undefined && rawMonths !== null) {
      if (
        !Array.isArray(rawMonths) ||
        rawMonths.length === 0 ||
        rawMonths.some(month => !Number.isInteger(month) || month < 1 || month > 12) ||
        new Set(rawMonths).size !== rawMonths.length
      ) {
        return Result.fail(new InvalidBestTimes('the months are distinct, from 1 to 12', given));
      }
      months = [...(rawMonths as number[])].sort((a, b) => a - b);
    }
    times.push({ months, from: range.from, to: range.to, crowd: level });
  }
  return Result.ok(times);
}
