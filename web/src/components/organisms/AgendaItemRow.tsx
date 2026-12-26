import { BusyButton } from '@web/components/atoms/BusyButton';
import { LongText } from '@web/components/molecules/LongText';
import { MoveVisit } from '@web/components/molecules/MoveVisit';
import { useCommand } from '@web/hooks/useCommand';
import { agendaKindOf, endOf, formatDay, httpLink } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { useAgenda, type AgendaItem, type AgendaTrip } from '@web/stores/agenda';
import { useAlert } from '@web/stores/alert';

export { agendaKindOf };

/**
 * A thing of the calendar: when, what, its kind, booked or only planned, whether it overlaps another, the trip it belongs to;
 * one's own entry removed (on a second gesture), said booked or attached to a trip covering its day, a trip's visit detached.
 */
export function AgendaItemRow({ item, trips }: { item: AgendaItem; trips: AgendaTrip[] }) {
  const T = words();
  const command = useCommand();
  const confirming = useAgenda(state => state.confirm === item.id);
  const kind = agendaKindOf(item);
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
          <BusyButton
            key="remove"
            class="pill-btn"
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
          item.booked ? null : (
            <BusyButton
              key="booked"
              class="pill-btn"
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
                class="pill-btn"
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
        ].filter(Boolean)
      : item.origin === 'visit'
        ? [
            <BusyButton
              key="detach"
              class="pill-btn"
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
  return (
    <li
      class={`agenda-item k-${kind}${item.booked ? '' : ' planned'}${overlap ? ' overlap' : ''}`}
      data-item={item.id}
      data-origin={item.origin}
    >
      <p class="agenda-line">
        <span class="agenda-time">{when}</span> <strong>{item.title}</strong>
      </p>{' '}
      <p class="agenda-tags">
        <span class="tag">{T.kinds[kind]}</span>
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
        ) : (
          <span class="tag">{T.mine}</span>
        )}
      </p>{' '}
      {item.place && item.place.name && item.origin !== 'stage' && <p class="muted">{item.place.name}</p>}{' '}
      {item.note && <LongText tag="p" class="muted" text={item.note} />}{' '}
      {item.origin === 'entry' && (
        <MoveVisit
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
      )}{' '}
      {(url || acts.length > 0) && (
        <p class="agenda-acts">
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer">
              {T.openLink}
            </a>
          )}
          {acts}
        </p>
      )}
    </li>
  );
}
