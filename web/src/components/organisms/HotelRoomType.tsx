import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { HotelField, HotelForm, valueOf } from '@web/components/molecules/HotelForm';
import { HotelTranslations } from '@web/components/organisms/HotelTranslations';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHotels, type Establishment, type RoomType } from '@web/stores/hotels';

const plural = (n: unknown, word: string) => `${n} ${(n as number) > 1 ? word : word.replace(/s$/, '')}`;
const cents = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);

/** A tool of a room type, folded under its title: a form that sends one command. */
function Tool({
  title,
  class: className,
  onSend,
  children,
}: {
  title: string;
  class?: string;
  onSend: (form: HTMLFormElement) => Promise<unknown>;
  children: (busy: boolean) => ComponentChildren;
}) {
  return (
    <details class={className}>
      <summary>{title}</summary>
      <HotelForm onSend={onSend}>{children}</HotelForm>
    </details>
  );
}

type Night = { date: string; free: number; units: number; booked: number; blocked: number };

/** A unit of the type, an ordinary listing: its page, and detached from the type to be searched on its own again. */
function UnitItem({ unit, n, base }: { unit: string; n: number; base: string }) {
  const T = words();
  const command = useCommand();
  const [busy, run] = useBusy();
  return (
    <li>
      <a href={`../listing/${S().keep}#${encodeURIComponent(unit)}`}>{T.type.unitN.replace('{n}', String(n))}</a>{' '}
      <code>{unit}</code>{' '}
      <Button
        class="linkbtn"
        data-detach={unit}
        busy={busy}
        onClick={() =>
          void run(async () => {
            useAlert.getState().hide();
            if (!confirm(T.type.detachConfirm)) return;
            const made = await command(base + '/units/' + encodeURIComponent(unit) + '/detach', {
              body: undefined,
              auth: useHotels.getState().auth,
            });
            if (made) {
              useAlert.getState().show('ok', T.type.detached);
              void useHotels.getState().load();
            }
          })
        }
      >
        {T.type.detach}
      </Button>
    </li>
  );
}

/** The units of the type, read each time the list is opened (GET …/room-types/{id}). */
function UnitList({ base }: { base: string }) {
  const T = words();
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'failed' } | { kind: 'read'; units: string[] }>({
    kind: 'loading',
  });
  const onToggle = async (event: Event) => {
    if (!(event.currentTarget as HTMLDetailsElement).open) return;
    const r = await S().call<{ unitIds: string[] }>(base, { auth: useHotels.getState().auth });
    setState(r.status !== 200 || !r.data ? { kind: 'failed' } : { kind: 'read', units: r.data.unitIds });
  };
  return (
    <details onToggle={onToggle}>
      <summary>{T.type.unitList}</summary>
      <div class="unit-list">
        {state.kind === 'loading' && <p class="muted small">{T.loading}</p>}
        {state.kind === 'failed' && <p class="alert error">{T.network}</p>}
        {state.kind === 'read' &&
          (state.units.length ? (
            <>
              <p class="muted small">{T.type.unitListNote}</p>
              <ul class="unit-items">
                {state.units.map((u, i) => (
                  <UnitItem key={u} unit={u} n={i + 1} base={base} />
                ))}
              </ul>
            </>
          ) : (
            <p class="muted small">{T.type.noUnits}</p>
          ))}
      </div>
    </details>
  );
}

/** A room type: its price, its units, its blocks, its nights. */
export function HotelRoomType({ establishment: e, type: t }: { establishment: Establishment; type: RoomType }) {
  const T = words();
  const command = useCommand();
  const auth = useHotels(state => state.auth);
  const [nights, setNights] = useState<{ kind: 'error'; text: string } | { kind: 'read'; nights: Night[] } | null>(
    null,
  );
  const base = '/establishments/' + encodeURIComponent(e.id) + '/room-types/' + encodeURIComponent(t.id);
  const today = new Date().toISOString().slice(0, 10);
  const say = (text: string) => useAlert.getState().show('ok', text);
  const reload = () => void useHotels.getState().load();
  return (
    <article class="room-type">
      <div class="one-head">
        <div>
          <h4>{t.name}</h4>
          <p class="muted small">
            {plural(t.capacity, T.guests)} · {S().money(t.nightlyPrice, t.currency, T.locale)} {T.perNight} ·{' '}
            {plural(t.units, T.units)}
          </p>
        </div>{' '}
        {e.status === 'published' && (
          <a class="small" href={`../room/${S().keep}#${encodeURIComponent(e.id)}/${encodeURIComponent(t.id)}`}>
            {T.seePage}
          </a>
        )}
      </div>{' '}
      <div class="type-tools">
        <HotelTranslations
          own={t.language}
          written={t.translations || []}
          fields={['name', 'description']}
          path={base}
          savedMessage={T.translations.typeSaved}
        />
        <Tool
          title={T.type.price}
          onSend={async form => {
            const made = await command(base + '/price', {
              method: 'PUT',
              body: { nightlyPrice: cents(valueOf(form, 'price')) },
              auth,
            });
            if (made) {
              say(T.type.priced);
              reload();
            }
          }}
        >
          {busy => (
            <>
              <p class="muted small">{T.type.priceNote}</p>
              <div class="inline">
                <HotelField
                  name="price"
                  label={T.types.price.replace('{cur}', t.currency)}
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={String(t.nightlyPrice / 100)}
                  required
                />
                <Button class="pill-btn" type="submit" busy={busy}>
                  {T.save}
                </Button>
              </div>
            </>
          )}
        </Tool>
        <Tool
          title={T.type.units}
          onSend={async form => {
            const made = await command(base + '/units', { body: { count: Number(valueOf(form, 'count')) }, auth });
            if (made) {
              say(T.type.unitsAdded.replace('{n}', (made.result as { unitIds: string[] }).unitIds.length));
              reload();
            }
          }}
        >
          {busy => (
            <>
              <p class="muted small">{T.type.unitsNote}</p>
              <div class="inline">
                <HotelField
                  name="count"
                  label={T.type.count}
                  type="number"
                  min="1"
                  max="50"
                  defaultValue="1"
                  required
                />
                <Button class="pill-btn" type="submit" busy={busy}>
                  {T.type.addUnits}
                </Button>
              </div>
            </>
          )}
        </Tool>
        <Tool
          title={T.type.attach}
          onSend={async form => {
            const made = await command(base + '/units/attach', {
              body: { listingId: valueOf(form, 'listingId').trim() },
              auth,
            });
            if (made) {
              say(T.type.attached);
              reload();
            }
          }}
        >
          {busy => (
            <>
              <p class="muted small">{T.type.attachNote}</p>
              <div class="inline">
                <HotelField name="listingId" label={T.type.listingId} required />
                <Button class="pill-btn" type="submit" busy={busy}>
                  {T.type.attachSubmit}
                </Button>
              </div>
            </>
          )}
        </Tool>
        <Tool
          title={T.type.block}
          onSend={async form => {
            const made = await command(base + '/block', {
              body: { count: Number(valueOf(form, 'count')), from: valueOf(form, 'from'), to: valueOf(form, 'to') },
              auth,
            });
            if (made) say(T.type.blocked.replace('{n}', (made.result as { unitIds: string[] }).unitIds.length));
          }}
        >
          {busy => (
            <>
              <p class="muted small">{T.type.blockNote}</p>
              <div class="two">
                <HotelField name="from" label={T.type.from} type="date" min={today} required />
                <HotelField name="to" label={T.type.to} type="date" min={today} required />
              </div>
              <div class="inline">
                <HotelField name="count" label={T.type.count} type="number" min="1" defaultValue="1" required />
                <Button class="pill-btn" type="submit" busy={busy}>
                  {T.type.blockSubmit}
                </Button>
              </div>
            </>
          )}
        </Tool>
        <Tool
          title={T.type.occupancy}
          class="occupancy-tool"
          onSend={async form => {
            const r = await S().call<Night[] & { error?: string }>(
              `${base}/occupancy?from=${valueOf(form, 'from')}&to=${valueOf(form, 'to')}`,
              { auth },
            );
            if (r.status !== 200)
              return setNights({
                kind: 'error',
                text: (r.data && T.errors?.[(r.data as { error?: string }).error ?? '']) || T.network,
              });
            setNights({ kind: 'read', nights: r.data || [] });
          }}
        >
          {busy => (
            <>
              <div class="two">
                <HotelField name="from" label={T.type.from} type="date" defaultValue={today} required />
                <HotelField
                  name="to"
                  label={T.type.to}
                  type="date"
                  defaultValue={new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10)}
                  required
                />
              </div>
              <Button class="pill-btn" type="submit" busy={busy}>
                {T.type.read}
              </Button>
              <div class="occupancy">
                {nights?.kind === 'error' && <p class="alert error">{nights.text}</p>}
                {nights?.kind === 'read' && (
                  <table class="ledger-table tabular occupancy-table">
                    <thead>
                      <tr>
                        <th>{T.type.night}</th>
                        <th>{T.type.free}</th>
                        <th>{T.type.booked}</th>
                        <th>{T.type.blockedW}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nights.nights.map(n => (
                        <tr key={n.date}>
                          <td>{S().day(n.date, T.locale)}</td>
                          <td>
                            {n.free} / {n.units}
                          </td>
                          <td>{n.booked}</td>
                          <td>{n.blocked}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </Tool>
        <UnitList base={base} />
      </div>
    </article>
  );
}
