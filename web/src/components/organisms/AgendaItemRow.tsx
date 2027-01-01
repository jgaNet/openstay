import { useEffect, useRef } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { LongText } from '@web/components/molecules/LongText';
import { MoveVisit } from '@web/components/molecules/MoveVisit';
import { useCommand } from '@web/hooks/useCommand';
import { agendaKindOf, endOf, formatDay, httpLink } from '@web/lib/agenda';
import { lang, words } from '@web/lib/akoste';
import { useAgenda, type AgendaItem, type AgendaTrip } from '@web/stores/agenda';
import { useAlert } from '@web/stores/alert';

export { agendaKindOf };

const COPY = {
  fr: { moreOf: 'Plus d’actions pour « {title} »' },
  en: { moreOf: 'More actions for “{title}”' },
};

/**
 * A thing of the calendar: when, what, where and its kind, booked or only planned, whether it overlaps another, the trip it belongs
 * to; its page beside it, and the rest behind « ⋯ », as a trip's visit has it (the owner, 1 January 2027): one's own entry moved,
 * said booked, attached to a trip covering its day or removed (on a second gesture); a trip's visit detached.
 */
export function AgendaItemRow({ item, trips }: { item: AgendaItem; trips: AgendaTrip[] }) {
  const T = words();
  const command = useCommand();
  const confirming = useAgenda(state => state.confirm === item.id);
  const kind = agendaKindOf(item);
  const menu = useRef<HTMLDetailsElement>(null);
  // The menu closes on a touch beside it, and on Escape, as a menu does.
  useEffect(() => {
    const close = (e: Event) => {
      const box = menu.current;
      if (!box?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.contains(e.target as Node)) box.open = false;
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  const overlap = item.overlaps && item.overlaps.length;
  const short = (iso: string) => formatDay(iso, T.locale, { day: 'numeric', month: 'short' });
  const when =
    item.origin === 'stage'
      ? T.stay.replace('{from}', short(item.day)).replace('{to}', short(item.endDay || ''))
      : item.time
        ? item.time + endOf(item)
        : T.allDay;
  const url = httpLink(item.url);
  const hide = () => useAlert.getState().hide();
  const done = async (text: string) => {
    await useAgenda.getState().load();
    useAlert.getState().show('ok', text);
  };
  const auth = useAgenda.getState().auth;
  const entry = `/agenda/entries/${encodeURIComponent(item.id)}`;
  const start = () => (hide(), useAgenda.getState().setConfirm(null));
  const acts =
    item.origin === 'entry'
      ? [
          item.booked ? null : (
            <BusyButton
              key="booked"
              class="trip-menu-item"
              data-action="booked"
              data-id={item.id}
              ask={start}
              work={async () => {
                if (await command(entry, { method: 'PATCH', body: { reservation: 'booked' }, auth }))
                  await done(T.markedBooked.replace('{title}', item.title));
              }}
            >
              {T.markBooked}
            </BusyButton>
          ),
          ...trips
            .filter(trip => trip.from <= item.day && item.day <= trip.to)
            .map(trip => (
              <BusyButton
                key={'attach-' + trip.id}
                class="trip-menu-item"
                data-action="attach"
                data-id={item.id}
                data-trip={trip.id}
                ask={start}
                work={async () => {
                  if (await command(entry + '/attach', { body: { tripId: trip.id }, auth }))
                    await done(T.attached.replace('{title}', item.title).replace('{name}', trip.name));
                }}
              >
                {T.attach.replace('{name}', trip.name)}
              </BusyButton>
            )),
          <BusyButton
            key="remove"
            class="trip-menu-item danger"
            data-action="remove"
            data-id={item.id}
            ask={() => {
              hide();
              if (useAgenda.getState().confirm !== item.id) {
                useAgenda.getState().setConfirm(item.id);
                return false;
              }
              useAgenda.getState().setConfirm(null);
            }}
            work={async () => {
              if (await command(entry, { method: 'DELETE', auth }))
                await done(T.removed.replace('{title}', item.title));
            }}
          >
            {confirming ? T.confirmRemove : T.remove}
          </BusyButton>,
        ].filter(Boolean)
      : item.origin === 'visit'
        ? [
            <BusyButton
              key="detach"
              class="trip-menu-item"
              data-action="detach"
              data-id={item.id}
              data-trip={item.tripId ?? undefined}
              ask={start}
              work={async () => {
                const path = `/trips/${encodeURIComponent(String(item.tripId))}/visits/${encodeURIComponent(item.id)}/detach`;
                if (await command(path, { auth })) await done(T.detached.replace('{title}', item.title));
              }}
            >
              {T.detach}
            </BusyButton>,
          ]
        : [];
  const move =
    item.origin === 'entry' ? (
      <MoveVisit
        key="move"
        title={item.title}
        day={item.day}
        time={item.time ?? null}
        window={item.window}
        locale={T.locale}
        onMove={async (day, time) => {
          start();
          if (await command(entry, { method: 'PATCH', body: { day, time }, auth }))
            await done(T.moved.replace('{title}', item.title));
        }}
      />
    ) : null;
  const where = [item.origin !== 'stage' ? item.place?.name : null, T.kinds[kind]].filter(Boolean).join(' · ');
  return (
    <li
      class={`agenda-item k-${kind}${item.booked ? '' : ' planned'}${overlap ? ' overlap' : ''}`}
      data-item={item.id}
      data-origin={item.origin}
    >
      <div class="agenda-head">
        <p class="agenda-line">
          <span class="agenda-time">{when}</span> <strong>{item.title}</strong>
        </p>
        {(move || acts.length > 0) && (
          <details class="trip-visit-more agenda-more" ref={menu}>
            <summary
              class="trip-chip"
              data-action="agenda-more"
              aria-label={COPY[lang()].moreOf.replace('{title}', item.title)}
            >
              <span aria-hidden="true">⋯</span>
            </summary>
            <div class="trip-visit-menu">
              {move}
              {acts}
            </div>
          </details>
        )}
      </div>
      {where && <p class="agenda-where muted">{where}</p>}
      <p class="agenda-tags">
        <span class={`tag ${item.booked ? 'booked' : ''}`} data-booked={item.booked ? 'yes' : 'no'}>
          {item.booked ? T.booked : item.reservation === 'needed' ? T.toBook : T.planned}
        </span>
        {overlap ? (
          <span class="tag overlap" data-overlap>
            {T.overlaps}
          </span>
        ) : null}
        {item.tripName ? (
          <a class="tag trip" href={`../trips/#${item.tripId}`}>
            {T.trip.replace('{name}', item.tripName)}
          </a>
        ) : null}
        {url && (
          <a class="tag agenda-link" href={url} target="_blank" rel="noopener noreferrer">
            {T.openLink} ↗
          </a>
        )}
      </p>
      {item.note && <LongText tag="p" class="muted" text={item.note} />}
    </li>
  );
}
