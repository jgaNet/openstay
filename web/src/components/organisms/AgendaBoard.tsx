import { AgendaMonth } from '@web/components/molecules/AgendaMonth';
import { AgendaItemRow } from '@web/components/organisms/AgendaItemRow';
import { addDays, formatDay, itemsOn, longDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import {
  firstOfMonth,
  monday,
  today,
  useAgenda,
  type Agenda,
  type AgendaItem,
  type AgendaMode,
} from '@web/stores/agenda';

export type AgendaBoardCopy = {
  display: string;
  modes: Record<AgendaMode, string>;
  previous: string;
  next: string;
  today: string;
  booked: string;
  planned: string;
  loading: string;
};

const on = (data: Agenda, d: string) => itemsOn(data.items, d);

function AgendaDay({ day: d, items, data }: { day: string; items: AgendaItem[]; data: Agenda }) {
  const T = words();
  const now = today();
  return (
    <section class={`agenda-day${d === now ? ' today' : ''}`} data-day={d}>
      <h2>
        {longDay(d, T.locale)}
        {d === now && (
          <>
            {' '}
            <span class="pill">{T.today}</span>
          </>
        )}
      </h2>{' '}
      {items.length ? (
        <ul class="agenda-items">
          {items.map(item => (
            <AgendaItemRow key={item.id} item={item} trips={data.trips} />
          ))}
        </ul>
      ) : (
        <p class="muted">{T.emptyDay}</p>
      )}
    </section>
  );
}

/**
 * The calendar by list, week or month (GET /agenda): the person's entries beside, read-only, the stages and visits of their
 * trips; what is booked told apart from what is only planned. A day of the month opens its week.
 */
export function AgendaBoard({ copy }: { copy: AgendaBoardCopy }) {
  const T = words();
  const { shown, failed, auth } = useAgenda();
  const go = (mode: AgendaMode, anchor: string) => {
    if (!auth) return;
    useAgenda.getState().ask(mode, anchor);
    void useAgenda.getState().load();
  };
  const nav = (button: 'mode' | 'previous' | 'next' | 'today', mode?: AgendaMode) => () => {
    const { mode: was, anchor } = useAgenda.getState();
    if (button === 'mode') return go(mode as AgendaMode, anchor);
    if (button === 'today') return go(was, today());
    const step = button === 'next' ? 1 : -1;
    if (was === 'month') {
      const d = new Date(firstOfMonth(anchor) + 'T00:00:00Z');
      d.setUTCMonth(d.getUTCMonth() + step);
      return go(was, d.toISOString().slice(0, 10));
    }
    go(was, addDays(anchor, 7 * step));
  };
  const pressed = (mode: AgendaMode) => (shown ? shown.mode === mode : undefined);
  let heading = '';
  let body;
  if (shown) {
    const { mode, anchor, data } = shown;
    const fmt = (iso: string, options: Intl.DateTimeFormatOptions) => formatDay(iso, T.locale, options);
    heading =
      mode === 'month'
        ? fmt(anchor, { month: 'long', year: 'numeric' })
        : mode === 'week'
          ? `${fmt(monday(anchor), { day: 'numeric', month: 'short' })} – ${fmt(addDays(monday(anchor), 6), { day: 'numeric', month: 'short', year: 'numeric' })}`
          : T.from.replace('{day}', longDay(anchor, T.locale));
    if (mode === 'list') {
      const dayOf = (i: AgendaItem) => (i.day < anchor && i.endDay ? anchor : i.day);
      const days = [...new Set(data.items.map(dayOf))].sort();
      body = days.length ? (
        days.map(d => <AgendaDay key={d} day={d} data={data} items={data.items.filter(i => dayOf(i) === d)} />)
      ) : (
        <p class="muted" data-empty>
          {T.empty}
        </p>
      );
    } else if (mode === 'week')
      body = Array.from({ length: 7 }, (_, n) => addDays(monday(anchor), n)).map(d => (
        <AgendaDay key={d} day={d} data={data} items={on(data, d)} />
      ));
    else
      body = (
        <AgendaMonth anchor={anchor} items={data.items} open={d => go('week', d)} locale={T.locale} now={today()} />
      );
  }
  if (failed) body = <p class="alert error">{failed}</p>;
  return (
    <>
      <div class="agenda-bar" id="agenda-modes" role="group" aria-label={copy.display}>
        <span class="agenda-modes">
          {(['list', 'week', 'month'] as const).map(mode => (
            <button key={mode} type="button" data-mode={mode} aria-pressed={pressed(mode)} onClick={nav('mode', mode)}>
              {copy.modes[mode]}
            </button>
          ))}
        </span>{' '}
        <span class="agenda-nav">
          <button
            type="button"
            class="pill-btn"
            data-nav="previous"
            aria-label={copy.previous}
            onClick={nav('previous')}
          >
            ‹
          </button>
          <strong id="agenda-heading" aria-live="polite">
            {heading}
          </strong>
          <button type="button" class="pill-btn" data-nav="next" aria-label={copy.next} onClick={nav('next')}>
            ›
          </button>
        </span>{' '}
        <button type="button" class="pill-btn" data-nav="today" onClick={nav('today')}>
          {copy.today}
        </button>
      </div>{' '}
      <p class="agenda-legend">
        <span>
          <span class="swatch" />
          {copy.booked}
        </span>
        <span>
          <span class="swatch planned" />
          {copy.planned}
        </span>
      </p>{' '}
      <div id="agenda-body">{body ?? <p class="muted">{copy.loading}</p>}</div>
    </>
  );
}
