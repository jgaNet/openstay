import { useRef, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { HotelArea, HotelField, HotelForm, valueOf } from '@web/components/molecules/HotelForm';
import { LanguageOptions } from '@web/components/molecules/HotelOptions';
import { HotelChannelManager } from '@web/components/organisms/HotelChannelManager';
import { HotelRoomType } from '@web/components/organisms/HotelRoomType';
import { HotelTranslations } from '@web/components/organisms/HotelTranslations';
import { useCommand } from '@web/hooks/useCommand';
import { words } from '@web/lib/akoste';
import { akosteMap, type MapPoint } from '@web/lib/akosteMap';
import { useAlert } from '@web/stores/alert';
import { useHotels, type Establishment } from '@web/stores/hotels';

const cents = (v: string) => Math.round(Number(String(v).replace(',', '.')) * 100);

/** Where the hotel is: placed once on a map (map.js's picker), and every room of it is placed there. */
function PlaceTool({ establishment: e, base }: { establishment: Establishment; base: string }) {
  const T = words();
  const command = useCommand();
  const picker = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const [point, setPoint] = useState<MapPoint | null>(null);
  const onToggle = (event: Event) => {
    if (!(event.currentTarget as HTMLDetailsElement).open || ready.current) return;
    ready.current = true;
    void akosteMap()?.picker(
      picker.current as HTMLDivElement,
      { ...(e.location || {}), query: e.location ? '' : `${e.address}, ${e.city}` },
      p => setPoint(p),
    );
  };
  return (
    <details onToggle={onToggle}>
      <summary>
        {T.place.title} <span class="muted small">{e.location ? T.place.placed : T.place.notPlaced}</span>
      </summary>
      <div class="picker" ref={picker} />
      <div class="actions">
        <BusyButton
          class="pill-btn"
          disabled={!point}
          work={async () => {
            useAlert.getState().hide();
            if (!point) return;
            const made = await command(base + '/location', {
              method: 'PUT',
              body: point,
              auth: useHotels.getState().auth,
            });
            if (made) {
              useAlert.getState().show('ok', T.place.saved);
              void useHotels.getState().load();
            }
          }}
        >
          {T.save}
        </BusyButton>
      </div>
      <p class="muted small">{T.place.note}</p>
    </details>
  );
}

/** An establishment: opened, placed, described, translated, connected to its channel manager, published; its room types. */
export function HotelEstablishment({ establishment: e }: { establishment: Establishment }) {
  const T = words();
  const command = useCommand();
  const auth = useHotels(state => state.auth);
  const base = '/establishments/' + encodeURIComponent(e.id);
  const say = (text: string) => useAlert.getState().show('ok', text);
  const reload = () => void useHotels.getState().load();
  return (
    <section class="auth-card listing-card" id={'e-' + e.id}>
      <div class="one-head">
        <div>
          <h2>{e.name}</h2>
          <p class="muted">
            {e.address} · {e.city}, {e.country}
            {e.receptionHours
              ? ' · ' + T.reception.replace('{from}', e.receptionHours.from).replace('{to}', e.receptionHours.to)
              : ''}
          </p>
        </div>
        <div>
          <span class={`pill ${e.status}`}>{T.status[e.status] || e.status}</span>
        </div>
      </div>{' '}
      <div class="actions head-actions">
        {e.status !== 'published' && (
          <BusyButton
            class="pill-btn primary"
            work={async () => {
              useAlert.getState().hide();
              const made = await command(base + '/publish', { body: undefined, auth });
              if (made) {
                say(T.published);
                reload();
              }
            }}
          >
            {T.publish}
          </BusyButton>
        )}
        <PlaceTool establishment={e} base={base} />
        <details>
          <summary>{T.describe}</summary>
          <HotelForm
            onSend={async form => {
              const body: Record<string, unknown> = {
                name: valueOf(form, 'name').trim(),
                description: valueOf(form, 'description').trim(),
                address: valueOf(form, 'address').trim(),
              };
              if (e.receptionHours) body.receptionHours = e.receptionHours;
              const made = await command(base, { method: 'PUT', body, auth });
              if (made) {
                say(T.saved);
                reload();
              }
            }}
          >
            {busy => (
              <>
                <HotelField name="name" label={T.open.name} required defaultValue={e.name} />
                <HotelArea name="description" label={T.open.description} value={e.description} />
                <HotelField name="address" label={T.open.address} required defaultValue={e.address} />
                <Button class="pill-btn" type="submit" busy={busy}>
                  {T.save}
                </Button>
              </>
            )}
          </HotelForm>
        </details>
        <HotelTranslations
          own={e.language}
          written={e.translations || []}
          fields={['description']}
          path={base}
          savedMessage={T.translations.saved}
        />
        <HotelChannelManager establishment={e} />
      </div>{' '}
      <div class="types">
        <h3>{T.types.title}</h3>
        {e.roomTypes.length ? null : <p class="muted small">{T.types.none}</p>}
        {e.roomTypes.map(t => (
          <HotelRoomType key={t.id} establishment={e} type={t} />
        ))}
        <details>
          <summary>
            <b>{T.types.add}</b>
          </summary>
          <HotelForm
            onSend={async form => {
              const made = await command(base + '/room-types', {
                body: {
                  name: valueOf(form, 'name').trim(),
                  description: valueOf(form, 'description').trim(),
                  capacity: Number(valueOf(form, 'capacity')),
                  nightlyPrice: cents(valueOf(form, 'price')),
                  language: valueOf(form, 'language'),
                },
                auth,
              });
              if (made) {
                say(T.types.added);
                reload();
              }
            }}
          >
            {busy => (
              <>
                <HotelField name="name" label={T.types.name} required />
                <HotelArea name="description" label={T.types.description} />
                <div class="two">
                  <HotelField
                    name="capacity"
                    label={T.types.capacity}
                    type="number"
                    min="1"
                    defaultValue="2"
                    required
                  />
                  <HotelField
                    name="price"
                    label={T.types.price.replace('{cur}', e.currency)}
                    type="number"
                    min="0"
                    step="0.01"
                    required
                  />
                </div>
                <div class="field">
                  <label>{T.types.language}</label>
                  <select name="language">
                    <LanguageOptions />
                  </select>
                  <p class="muted small">{T.types.languageNote}</p>
                </div>
                <Button class="pill-btn primary" type="submit" busy={busy}>
                  {T.types.addSubmit}
                </Button>
              </>
            )}
          </HotelForm>
        </details>
      </div>
    </section>
  );
}
