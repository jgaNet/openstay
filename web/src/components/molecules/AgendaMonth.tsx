import { addDays, agendaKindOf, formatDay, itemsOn, longDay, rangeOf, type AgendaItem } from '@web/lib/agenda';

/**
 * A month of the calendar by whole weeks, Monday first: each day a button with its number, its name for a screen reader, the first
 * three things of the day in their kind's colour (dashed when only planned) and how many more. The calendar page draws it (its
 * `agenda-month`), and so does the assistant's view of the calendar (its `month`); pressing a day opens it.
 */
export function AgendaMonth({
  anchor,
  items,
  open,
  locale,
  now,
  class: className = 'agenda-month',
}: {
  anchor: string;
  items: AgendaItem[];
  open: (day: string) => void;
  locale: string;
  /** Today, as the person's device says it: drawn as such. */
  now: string;
  class?: string;
}) {
  const { from, to } = rangeOf('month', anchor);
  const cells: string[] = [];
  for (let d = from; d <= (to as string); d = addDays(d, 1)) cells.push(d);
  return (
    <div class={className}>
      {cells.slice(0, 7).map(d => (
        <span class="head" key={'h' + d}>
          {formatDay(d, locale, { weekday: 'short' })}
        </span>
      ))}
      {cells.map(d => {
        const shown = itemsOn(items, d);
        return (
          <button
            type="button"
            key={d}
            class={`cell${d.slice(0, 7) === anchor.slice(0, 7) ? '' : ' other'}${d === now ? ' today' : ''}`}
            data-cell={d}
            onClick={() => open(d)}
          >
            <span class="n">{Number(d.slice(8))}</span>
            <span class="sr-only">{longDay(d, locale)}</span>{' '}
            {shown.slice(0, 3).map(i => (
              <span key={i.id} class={`dot k-${agendaKindOf(i)}${i.booked ? '' : ' planned'}`}>
                {i.title}
              </span>
            ))}{' '}
            {shown.length > 3 && <span class="more">+{shown.length - 3}</span>}
          </button>
        );
      })}
    </div>
  );
}
