import { useRef, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { HotelField, HotelForm, valueOf } from '@web/components/molecules/HotelForm';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHotels, type Establishment } from '@web/stores/hotels';

type Connection = {
  id: string;
  propertyId: string;
  status: string;
  connectedAt: string;
  mappings: { roomTypeId: string; channelRoomTypeId?: string; channelRateId?: string }[];
  hotelCode: string | null;
  hotelCodeExpiresAt: string | null;
  hotelCodeExpired?: boolean;
};
type Activity = {
  entries: { at: string; kind: string; subject: string; nights?: number; bookingId?: string; reason?: string }[];
  notTold: { bookingId: string; subject: string; reason?: string }[];
};
type Read = { connection: Connection | null; activity: { status: number; data: Activity | null } | null; read: number };

/**
 * The channel manager (the hotel-distribution storm, ADR 151): the establishment's connection to its property in the channel
 * manager (GET and POST /establishments/{id}/channel-connection), the mapping of its room types (PUT
 * /channel-connections/{id}/mapping), pause, resume and disconnect, and what was received and told (GET …/activity). A
 * connection is pending until Channex sends the hotel code Akoste gave it (ADR 162). Read when first opened.
 */
export function HotelChannelManager({ establishment: e }: { establishment: Establishment }) {
  const T = words();
  const C = T.channel;
  const command = useCommand();
  const [read, setRead] = useState<Read | null>(null);
  const ready = useRef(false);
  const auth = useHotels.getState().auth;
  const base = '/channel-connections/';
  const reasonOf = (reason?: string) => (reason ? C.reasons[reason] || reason : '');
  const show = (kind: string, text: string) => useAlert.getState().show(kind, text);

  const render = async () => {
    const r = await S().call<Connection>('/establishments/' + encodeURIComponent(e.id) + '/channel-connection', {
      auth,
    });
    const connection = r.status === 200 ? r.data : null;
    const usable =
      connection &&
      connection.status !== 'disconnected' &&
      !(connection.status === 'pending' && connection.hotelCodeExpired);
    const activity = usable
      ? await S().call<Activity>(base + encodeURIComponent(connection.id) + '/activity', { auth })
      : null;
    setRead(was => ({ connection, activity, read: (was?.read ?? 0) + 1 }));
  };

  const onToggle = (event: Event) => {
    if (!(event.currentTarget as HTMLDetailsElement).open || ready.current) return;
    ready.current = true;
    render().catch(() => show('error', T.network));
  };

  let content = null;
  if (read) {
    const { connection } = read;
    const state = connection ? C[connection.status] || connection.status : C.none;
    const pending = connection && connection.status === 'pending';
    const head = (
      <>
        <summary>
          {C.title} <span class="muted small">· {state}</span>
        </summary>
        <p class="muted small">{C.hint}</p>
      </>
    );
    if (!connection || connection.status === 'disconnected' || (pending && connection.hotelCodeExpired))
      content = (
        <>
          {head}
          {pending && <p class="alert notice small">{C.codeExpired}</p>}
          <HotelForm
            key={read.read}
            onSend={async form => {
              const made = await command('/establishments/' + encodeURIComponent(e.id) + '/channel-connection', {
                body: { propertyId: valueOf(form, 'propertyId').trim() },
                auth,
              });
              if (made) {
                show('ok', C.connectedDone);
                await render();
              }
            }}
          >
            {busy => (
              <>
                <HotelField
                  name="propertyId"
                  label={C.propertyId}
                  required
                  defaultValue={connection ? connection.propertyId : ''}
                />
                <Button class="pill-btn primary" type="submit" busy={busy}>
                  {pending ? C.reconnect : C.connect}
                </Button>
              </>
            )}
          </HotelForm>
        </>
      );
    else {
      const id = encodeURIComponent(connection.id);
      const mappingOf = (typeId: string) => connection.mappings.find(m => m.roomTypeId === typeId) || {};
      const act = (path: string, done: string) => async () => {
        useAlert.getState().hide();
        const made = await command(base + id + path, { body: undefined, auth });
        if (made) {
          show('ok', done);
          await render();
        }
      };
      const disconnect = act('/disconnect', C.disconnectedDone);
      const a = read.activity && read.activity.status === 200 ? read.activity.data : null;
      const line = (each: Activity['entries'][number], i: number) => (
        <li key={i}>
          <span class="muted small">{S().when(each.at, T.locale)}</span> · {C.kinds[each.kind] || each.kind} ·{' '}
          {C.subjects[each.subject] || each.subject}
          {each.nights ? ' · ' + C.nights.replace('{n}', String(each.nights)) : ''}
          {each.bookingId ? ' · ' + C.booking.replace('{id}', each.bookingId.slice(0, 8)) : ''}
          {each.reason ? ' · ' + reasonOf(each.reason) : ''}
        </li>
      );
      content = (
        <>
          {head}
          <p class="muted small">
            {C.property
              .replace('{id}', connection.propertyId)
              .replace('{when}', S().when(connection.connectedAt, T.locale))}
          </p>
          {connection.hotelCode === null ? (
            <div>
              <p class="muted small">{C.codeHidden}</p>
            </div>
          ) : pending ? (
            <div class="alert notice small">
              <h4>{C.codeTitle}</h4>
              <p>
                <code>{connection.hotelCode}</code>
              </p>
              <p>{C.codeSteps.replace('{when}', S().when(String(connection.hotelCodeExpiresAt), T.locale))}</p>
            </div>
          ) : (
            <div>
              <p class="muted small">{C.codeKept.replace('{code}', connection.hotelCode)}</p>
            </div>
          )}
          <HotelForm
            key={read.read}
            onSend={async form => {
              const mappings = e.roomTypes
                .map((t, i) => ({
                  roomTypeId: t.id,
                  channelRoomTypeId: valueOf(form, 'room-' + i).trim(),
                  channelRateId: valueOf(form, 'rate-' + i).trim(),
                }))
                .filter(m => m.channelRoomTypeId || m.channelRateId);
              const made = await command(base + id + '/mapping', { method: 'PUT', body: { mappings }, auth });
              if (made) {
                show('ok', C.mapped);
                await render();
              }
            }}
          >
            {busy => (
              <>
                <h4>{C.mapping}</h4>
                <p class="muted small">{C.mappingNote}</p>
                {e.roomTypes.map((t, i) => (
                  <div class="two" key={t.id}>
                    <div class="field">
                      <label>
                        {t.name} · {C.channelRoomType}
                      </label>
                      <input
                        type="text"
                        name={'room-' + i}
                        aria-label={`${t.name} · ${C.channelRoomType}`}
                        defaultValue={(mappingOf(t.id) as { channelRoomTypeId?: string }).channelRoomTypeId || ''}
                      />
                    </div>
                    <div class="field">
                      <label>{C.channelRate}</label>
                      <input
                        type="text"
                        name={'rate-' + i}
                        aria-label={`${t.name} · ${C.channelRate}`}
                        defaultValue={(mappingOf(t.id) as { channelRateId?: string }).channelRateId || ''}
                      />
                    </div>
                  </div>
                ))}
                <Button class="pill-btn" type="submit" busy={busy}>
                  {C.map}
                </Button>
              </>
            )}
          </HotelForm>
          <div class="actions" key={'actions-' + read.read}>
            {connection.status === 'connected' && (
              <BusyButton class="pill-btn " work={act('/pause', C.paused2)}>
                {C.pause}
              </BusyButton>
            )}
            {connection.status === 'paused' && (
              <BusyButton class="pill-btn " work={act('/resume', C.resumed)}>
                {C.resume}
              </BusyButton>
            )}
            <BusyButton class="pill-btn " work={async () => (confirm(C.disconnectConfirm) ? disconnect() : undefined)}>
              {C.disconnect}
            </BusyButton>
          </div>
          <div>
            {a && (
              <>
                <h4>{C.activity}</h4>
                {a.notTold.length ? (
                  <p class="alert notice small">
                    {C.notTold} :{' '}
                    {a.notTold
                      .map(
                        each =>
                          `${C.booking.replace('{id}', each.bookingId.slice(0, 8))} (${C.subjects[each.subject] || each.subject}, ${reasonOf(each.reason)})`,
                      )
                      .join(', ')}
                  </p>
                ) : null}
                {a.entries.length ? (
                  <ul class="small">{a.entries.slice(0, 30).map(line)}</ul>
                ) : (
                  <p class="muted small">{C.noActivity}</p>
                )}
              </>
            )}
          </div>
        </>
      );
    }
  }
  return <details onToggle={onToggle}>{content ?? <summary>{C.title}</summary>}</details>;
}
