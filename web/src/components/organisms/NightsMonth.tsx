import { addDays, at, weeksOf } from '@web/lib/nights';

/**
 * One month of a calendar of nights (`section.month`), Monday first: each day a button (`.day[data-date]`) marked with its night
 * as the answer says it (`data-night`), the dates picked pressed and the nights between marked (`data-picked="between"`). A day
 * the answer does not cover is a button only where a stay may end on it (`pickable`); otherwise its cell is empty.
 */
export function NightsMonth({
  first,
  locale,
  stateOf,
  covered,
  pickable,
  picked,
  labelOf,
  onPick,
}: {
  /** The month's first day (YYYY-MM-DD). */
  first: string;
  locale: string;
  /** The kind of the date's night (free, taken, import), or null. */
  stateOf(date: string): string | null;
  /** Whether the answer says anything of the date. */
  covered(date: string): boolean;
  pickable(date: string): boolean;
  picked(date: string): 'end' | 'between' | null;
  labelOf(date: string, state: string | null): string;
  onPick(date: string): void;
}) {
  const monday = '2024-01-01';
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const weekdayLong = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  const name = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at(first));
  return (
    <section class="month" aria-label={name}>
      <h2>{name}</h2>
      <table aria-label={name}>
        <thead>
          <tr>
            {Array.from({ length: 7 }, (_, i) => (
              <th scope="col" abbr={weekdayLong.format(at(addDays(monday, i)))}>
                {weekday.format(at(addDays(monday, i)))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(first).map(week => (
            <tr>
              {Array.from({ length: 7 }, (_, i) => {
                const date = week[i];
                if (!date) return <td />;
                if (!covered(date) && !pickable(date))
                  return (
                    <td>
                      <span class="muted" aria-hidden="true" />
                    </td>
                  );
                const state = stateOf(date);
                const mark = picked(date);
                return (
                  <td>
                    <button
                      type="button"
                      class="day"
                      data-date={date}
                      data-night={state ?? undefined}
                      data-picked={mark === 'between' ? 'between' : undefined}
                      aria-pressed={mark === 'end' ? 'true' : 'false'}
                      aria-label={labelOf(date, state)}
                      onClick={() => onPick(date)}
                    >
                      {String(at(date).getUTCDate())}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
