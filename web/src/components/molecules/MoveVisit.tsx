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
  onMove,
}: {
  title: string;
  day: string;
  time: string | null;
  window: WindowDay[] | null | undefined;
  from?: string;
  to?: string;
  locale: string;
  onMove: (day: string, time: string | null) => Promise<unknown>;
}) {
  const t = locale.startsWith('fr') ? COPY.fr : COPY.en;
  const days = moveDays(window, from, to);
  const [chosen, setChosen] = useState(days && days.some(d => d.day === day) ? day : (days?.[0]?.day ?? day));
  const box = useRef<HTMLDivElement>(null);
  const hours: Hours = (days && days.find(d => d.day === chosen)) || { opens: null, closes: null };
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
              onChange={e => setChosen((e.target as HTMLInputElement).value)}
            />
          )}
        </label>{' '}
        {free ? (
          <TimeChoice key={chosen} hours={hours} value={time} locale={locale} />
        ) : fixed ? (
          <span class="muted">{t.at.replace('{time}', fixed)}</span>
        ) : null}{' '}
        <BusyButton
          class="pill-btn"
          data-action="move-visit"
          work={async () => {
            const input = box.current?.querySelector<HTMLInputElement>('[data-time-choice] input');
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
