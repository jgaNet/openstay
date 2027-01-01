import type { DeckCardData } from '@web/stores/trip';

/** The hours a thing to do can be done in on a day: from `opens` to `closes`, either unknown. */
export type Hours = { opens: string | null; closes: string | null };

/** The hours a card can be done in on a day: those of the day it is open, else its own start and end. */
export function hoursOn(card: DeckCardData, day: string | null | undefined): Hours {
  const open = card.days && card.days.find(d => d.day === day);
  if (open) return { opens: open.opens, closes: open.closes };
  return { opens: card.time ?? null, closes: card.endTime ?? null };
}

/** The time the person chose on a card (`[data-time-choice] input`), within its hours; else its own time. */
export function chosenTime(node: Element | null, card: DeckCardData): string | null {
  const input = node?.querySelector<HTMLInputElement>('[data-time-choice] input');
  if (!input) return card.time || null;
  return input.value && input.checkValidity() ? input.value : null;
}

/** An outing's days as a card offers them, each with its hours, when it can be done on several: else none, its day is set. */
export function daysOfEvent(event: {
  days?: unknown;
  time?: string | null;
  endTime?: string | null;
}): DeckCardData['days'] {
  const days = Array.isArray(event.days) ? event.days.filter((d): d is string => typeof d === 'string') : [];
  if (days.length < 2) return undefined;
  return days.map(day => ({ day, opens: event.time ?? null, closes: event.endTime ?? null }));
}

type Hourly = { day: string; opens: string | null; closes: string | null };

/**
 * When a thing to do found can be done, as it is kept with it (the storm fresh-proposals): the days it is open with their hours (a
 * place), or the days it is on at its own hours (an outing), else its one day; it is then moved only within them. None for a visit
 * proposed by a member or the assistant, or with no day.
 */
export function windowOf(item: {
  day?: string | null;
  time?: string | null;
  endTime?: string | null;
  days?: unknown;
  openDays?: unknown;
  suggestion?: unknown;
}): Hourly[] | null {
  if (item.suggestion) return null;
  const hourly = (list: unknown): Hourly[] =>
    Array.isArray(list)
      ? list.flatMap(each =>
          typeof each === 'string'
            ? [{ day: each, opens: item.time ?? null, closes: item.endTime ?? null }]
            : each && typeof each.day === 'string'
              ? [{ day: each.day, opens: each.opens ?? null, closes: each.closes ?? null }]
              : [],
        )
      : [];
  const days = hourly(item.openDays).length ? hourly(item.openDays) : hourly(item.days);
  if (days.length) return days.slice(0, 62);
  return item.day ? [{ day: item.day, opens: item.time ?? null, closes: item.endTime ?? null }] : null;
}

const COPY = { fr: { time: 'À quelle heure ?', brief: 'à' }, en: { time: 'At what time?', brief: 'at' } };

/**
 * Whether the time a thing to do is kept at is the person's to choose (the storm fresh-proposals): it is, within its hours, when they
 * span a while (an outing from 14:00 to 18:00, a place open 10:00–19:00) or are not known; it is not when it starts at a set time
 * with no end, or ends past midnight.
 */
export function timeIsChosen(hours: Hours, fixed: string | null | undefined): boolean {
  if (hours.opens && hours.closes) return hours.opens < hours.closes;
  return !fixed;
}

/** A time kept within the hours, else the first of them; none when none is given (a place is then kept without a time). */
export function timeWithin(hours: Hours, chosen: string | null | undefined): string | null {
  const value = chosen && /^\d{2}:\d{2}$/.test(chosen) ? chosen : null;
  if (!value) return null;
  if (hours.opens && value < hours.opens) return hours.opens;
  if (hours.closes && value > hours.closes) return hours.opens ?? null;
  return value;
}

/**
 * The time to keep a thing to do at, chosen by the person among its hours of the day chosen (the storm fresh-proposals): first its
 * start, or nothing when its hours are not known. Read by the deck from the `[data-time-choice] input` of the card.
 */
export function TimeChoice({
  hours,
  value,
  locale,
  class: cls,
  brief = false,
}: {
  hours: Hours;
  value: string | null | undefined;
  locale: string;
  class?: string;
  /** Beside the day, on its line: « à » shown, the whole question said to a screen reader. */
  brief?: boolean;
}) {
  const t = locale.startsWith('fr') ? COPY.fr : COPY.en;
  return (
    <label class={cls ?? 'time-choice'} data-time-choice="">
      {brief ? (
        <span>
          <span aria-hidden="true">{t.brief}</span>
          <span class="sr-only">{t.time}</span>
        </span>
      ) : (
        <span>{t.time}</span>
      )}
      <input
        type="time"
        name="time"
        step={300}
        min={hours.opens ?? undefined}
        max={hours.closes ?? undefined}
        value={timeWithin(hours, value) ?? ''}
      />
    </label>
  );
}
