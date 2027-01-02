import { Fragment } from 'preact';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { AgendaMonth } from '@web/components/molecules/AgendaMonth';
import { AgendaItemRow } from '@web/components/organisms/AgendaItemRow';
import { addDays, formatDay, itemsOn, longDay } from '@web/lib/agenda';
import { lang, words } from '@web/lib/akoste';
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
  loading: string;
};

const on = (data: Agenda, d: string) => itemsOn(data.items, d);

/** At least this many free days between two dates draw a dotted line between them, as the trip's days do. */
const GAP = 3;

const FREE = {
  fr: { free: '{n} jours libres', range: 'du {from} au {to}' },
  en: { free: '{n} free days', range: '{from} to {to}' },
};

/** The days from one date to another, the first counted and the last not. */
const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Free days between two dates: a dotted line, nothing more; a screen reader hears how many and when. */
function AgendaGap({ from, days }: { from: string; days: number }) {
  const T = words();
  const q = FREE[lang()];
  const short = (d: string) => formatDay(d, T.locale, { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <div class="days-gap agenda-gap" data-gap={from}>
      <span class="sr-only">
        {q.free.replace('{n}', String(days))}{' '}
        {q.range.replace('{from}', short(from)).replace('{to}', short(addDays(from, days - 1)))}
      </span>
    </div>
  );
}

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

/** Whether the period a view shows holds today: the list from today, today's week, today's month. */
const holdsToday = (mode: AgendaMode, anchor: string) => {
  const now = today();
  if (mode === 'month') return anchor.slice(0, 7) === now.slice(0, 7);
  if (mode === 'week') return monday(anchor) === monday(now);
  return anchor === now;
};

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
      // The last day a date keeps busy: a stay runs to the day before its end.
      const busyTo = (d: string) =>
        data.items
          .filter(i => dayOf(i) === d)
          .reduce((last, i) => (i.endDay && addDays(i.endDay, -1) > last ? addDays(i.endDay, -1) : last), d);
      body = days.length ? (
        days.map((d, n) => {
          const last = n > 0 ? busyTo(days[n - 1]!) : null;
          const free = last ? between(last, d) - 1 : 0;
          return (
            <Fragment key={d}>
              {free >= GAP && <AgendaGap from={addDays(last!, 1)} days={free} />}
              <AgendaDay day={d} data={data} items={data.items.filter(i => dayOf(i) === d)} />
            </Fragment>
          );
        })
      ) : (
        <p class="muted" data-empty>
          {T.empty}
        </p>
      );
    } else if (mode === 'week') {
      // Free days in a row, three or more, are one dotted line; today stays, to be seen.
      const week = Array.from({ length: 7 }, (_, n) => addDays(monday(anchor), n));
      const free = (d: string) => !on(data, d).length && d !== today();
      const runs: string[][] = [];
      for (const d of week) {
        const last = runs.at(-1);
        if (last && free(d) && free(last.at(-1)!)) last.push(d);
        else runs.push([d]);
      }
      body = runs.flatMap(run =>
        run.length >= GAP && free(run[0]!)
          ? [<AgendaGap key={run[0]} from={run[0]!} days={run.length} />]
          : run.map(d => <AgendaDay key={d} day={d} data={data} items={on(data, d)} />),
      );
    } else
      body = (
        <AgendaMonth anchor={anchor} items={data.items} open={d => go('week', d)} locale={T.locale} now={today()} />
      );
  }
  if (failed) body = <p class="alert error">{failed}</p>;
  return (
    <>
      {/* The view chosen, and the period it shows, moved one step either way (the owner, 1 January 2027): « today » only once
          the period shown no longer holds it. */}
      <div class="agenda-bar" id="agenda-modes">
        <div class="agenda-modes" role="group" aria-label={copy.display}>
          {(['list', 'week', 'month'] as const).map(mode => (
            <button key={mode} type="button" data-mode={mode} aria-pressed={pressed(mode)} onClick={nav('mode', mode)}>
              {copy.modes[mode]}
            </button>
          ))}
        </div>
        <div class="agenda-nav">
          <button
            type="button"
            class="agenda-step"
            data-nav="previous"
            aria-label={copy.previous}
            onClick={nav('previous')}
          >
            <IconSvg path="m15 6-6 6 6 6" />
          </button>
          <span class="agenda-when">
            <strong id="agenda-heading" aria-live="polite">
              {heading}
            </strong>
            {shown && !holdsToday(shown.mode, shown.anchor) && (
              <button type="button" class="agenda-today" data-nav="today" onClick={nav('today')}>
                {copy.today}
              </button>
            )}
          </span>
          <button type="button" class="agenda-step" data-nav="next" aria-label={copy.next} onClick={nav('next')}>
            <IconSvg path="m9 6 6 6-6 6" />
          </button>
        </div>
      </div>{' '}
      <div id="agenda-body">{body ?? <p class="muted">{copy.loading}</p>}</div>
    </>
  );
}
