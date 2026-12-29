import { useRef, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { formatDay } from '@web/lib/agenda';
import { TimeChoice, timeIsChosen, type Hours } from '@web/components/molecules/TimeChoice';

type WindowDay = { day: string; opens: string | null; closes: string | null };

const COPY = {
  fr: {
    move: 'Déplacer',
    moveOf: 'Déplacer « {title} »',
    day: 'Quel jour ?',
    at: 'à {time}',
    save: 'Déplacer ici',
  },
  en: {
    move: 'Move',
    moveOf: 'Move “{title}”',
    day: 'Which day?',
    at: 'at {time}',
    save: 'Move here',
  },
};

/**
 * The days a kept thing to do can go to (the storm fresh-proposals): those its source gave, within `from`–`to` when they are
 * given, with their hours; with none from its source, every day from `from` to `to`, at any time, or, with no range, none: a day
 * is then typed.
 */
export function moveDays(window: WindowDay[] | null | undefined, from?: string, to?: string): WindowDay[] | null {
  const inside = (day: string) => (!from || day >= from) && (!to || day <= to);
  if (window && window.length) return window.filter(each => inside(each.day));
  if (!from || !to) return null;
  const days: WindowDay[] = [];
  for (let day = from; day <= to && days.length < 62;) {
    days.push({ day, opens: null, closes: null });
    const next = new Date(`${day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    day = next.toISOString().slice(0, 10);
  }
  return days;
}

/** A time `HH:MM` rounded up to the next five minutes, as the time field steps. */
function ceil5(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const t = Math.min(23 * 60 + 55, Math.ceil((h * 60 + m) / 5) * 5);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * The days still to come from `now` (the application's now: its day and the time there): none before it, and on its day only
 * the hours not yet past; a thing at a set time already gone that day is not offered. Each day keeps `from`, the earliest time
 * it can still be moved to.
 */
export function daysAhead(
  days: WindowDay[],
  now: { day: string; time: string | null } | null | undefined,
): (WindowDay & { from?: string })[] {
  if (!now) return days;
  const at = now.time ? ceil5(now.time) : null;
  return days.flatMap(d => {
    if (d.day < now.day) return [];
    if (d.day > now.day || !at) return [d];
    const range = d.opens && d.closes ? d.opens < d.closes : !d.opens;
    if (!range) return d.opens && d.opens > at ? [d] : [];
    if (d.closes && d.closes <= at) return [];
    return [{ ...d, from: d.opens && d.opens > at ? d.opens : at }];
  });
}

/**
 * Moves a kept thing to do to another day or time, when that is possible (the storm fresh-proposals): to one of the days its source
 * gave and within its hours that day, else to any day of its trip; the server refuses the rest (VisitOutsideItsHours). Shown only
 * when there is somewhere else to move it.
 */
export function MoveVisit({
  title,
  day,
  time,
  window,
  from,
  to,
  locale,
  now,
  onMove,
}: {
  title: string;
  day: string;
  time: string | null;
  window: WindowDay[] | null | undefined;
  from?: string;
  to?: string;
  locale: string;
  /** The application's now: nothing is moved before it. */
  now?: { day: string; time: string | null } | null;
  onMove: (day: string, time: string | null) => Promise<unknown>;
}) {
  const t = locale.startsWith('fr') ? COPY.fr : COPY.en;
  const listed = moveDays(window, from, to);
  const days = listed && daysAhead(listed, now);
  const [chosen, setChosen] = useState(days && days.some(d => d.day === day) ? day : (days?.[0]?.day ?? day));
  const box = useRef<HTMLDivElement>(null);
  const today = days && days.find(d => d.day === chosen);
  const hours: Hours = today || { opens: null, closes: null };
  // On the day of now, the time field starts at now: what is past cannot be chosen.
  const field: Hours = today?.from ? { opens: today.from, closes: hours.closes } : hours;
  const fixed = window && window.length ? hours.opens : null;
  const free = timeIsChosen(hours, fixed);
  // Nowhere else to go: one day, at a set time.
  if (days && days.length <= 1 && !free && days[0]?.day === day) return null;
  if (days && !days.length) return null;
  const label = (iso: string) => formatDay(iso, locale, { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <details class="move-visit" data-move={title}>
      <summary aria-label={t.moveOf.replace('{title}', title)}>{t.move}</summary>
      <div class="move-visit-form" ref={box}>
        <label>
          <span>{t.day}</span>
          {days ? (
            <select name="day" value={chosen} onChange={e => setChosen((e.target as HTMLSelectElement).value)}>
              {days.map(d => (
                <option key={d.day} value={d.day}>
                  {label(d.day) + (d.opens ? ` · ${d.opens}${d.closes ? `–${d.closes}` : ''}` : '')}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="date"
              name="day"
              value={chosen}
              min={now?.day}
              onChange={e => setChosen((e.target as HTMLInputElement).value)}
            />
          )}
        </label>{' '}
        {free ? (
          <TimeChoice key={chosen} hours={field} value={time} locale={locale} />
        ) : fixed ? (
          <span class="muted">{t.at.replace('{time}', fixed)}</span>
        ) : null}{' '}
        <BusyButton
          class="pill-btn"
          data-action="move-visit"
          work={async () => {
            const input = box.current?.querySelector<HTMLInputElement>('[data-time-choice] input');
            // A time typed outside what can be chosen (before now, past closing) is said, not dropped.
            if (free && input && input.value && !input.checkValidity()) return void input.reportValidity();
            const at = free ? (input && input.value && input.checkValidity() ? input.value : null) : fixed;
            const target =
              box.current?.querySelector<HTMLInputElement | HTMLSelectElement>('[name="day"]')?.value || chosen;
            await onMove(target, at);
          }}
        >
          {t.save}
        </BusyButton>
      </div>
    </details>
  );
}
