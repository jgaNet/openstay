import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { RoomDetails } from '@web/components/organisms/RoomDetails';
import { RoomStay, type RoomStayCopy } from '@web/components/organisms/RoomStay';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY: Record<'fr' | 'en', RoomStayCopy> = {
  fr: {
    title: 'Votre séjour',
    checkIn: 'Arrivée',
    checkOut: 'Départ',
    guests: 'Voyageurs',
    rooms: 'Chambres',
    submit: 'Voir le prix complet',
  },
  en: {
    title: 'Your stay',
    checkIn: 'Check-in',
    checkOut: 'Check-out',
    guests: 'Guests',
    rooms: 'Rooms',
    submit: 'See the full price',
  },
};

type Read =
  | { kind: 'waiting' }
  | { kind: 'notFound' }
  | { kind: 'failed' }
  | { kind: 'read'; establishment: any; type: any; unit: any | null };

/**
 * A room type's page (the site's former room.js): the establishment and the type (GET /establishments/{e}, GET /establishments/{e}/room-types/{t}),
 * the price of one room for anyone, then, signed in, the stay of several rooms held, quoted and booked together. The page decides
 * nothing: what the establishment or the calendar refuses comes back by the rule's name.
 */
export default function RoomPage() {
  const T = words();
  const [establishmentId, typeId] = location.hash.replace(/^#/, '').split('/').map(decodeURIComponent);
  const show = useAlert(state => state.show);
  const [read, setRead] = useState<Read>({ kind: 'waiting' });
  const [formHidden, setFormHidden] = useState(false);
  const [unitsFact, setUnitsFact] = useState<string | null>(null);
  const ready = Boolean(S().api || S().demo) && Boolean(establishmentId && typeId);

  useLayoutEffect(() => {
    if (!S().api && !S().demo) {
      show('notice', T.prelaunch);
      return setFormHidden(true);
    }
    if (S().demo) show('notice', T.demo);
    if (!establishmentId || !typeId) show('error', T.noId);
  }, []);

  useEffect(() => {
    if (!ready) return;
    // Another type of the same establishment is the same page under another hash.
    const again = () => location.reload();
    window.addEventListener('hashchange', again);
    (async () => {
      const base = '/establishments/' + encodeURIComponent(establishmentId);
      // The texts in the page's language when the hotel has them, else in their own (ADR 126).
      const language = T.locale;
      const [e, t] = await Promise.all([
        S().call<any>(base, { language }),
        S().call<any>(base + '/room-types/' + encodeURIComponent(typeId), { language }),
      ]);
      if (e.status === 404 || t.status === 404) return (setRead({ kind: 'notFound' }), setFormHidden(true));
      if (e.status !== 200 || t.status !== 200) return (setRead({ kind: 'failed' }), setFormHidden(true));
      const units = t.data.unitIds || [];
      // The photos and the trader are a unit's, an ordinary listing's: the first unit speaks for the type.
      const first = units.length ? await S().call<any>('/listings/' + encodeURIComponent(units[0])) : null;
      const unit = first && first.status === 200 ? first.data : null;
      document.title = `${t.data.name} — ${e.data.name} — Akoste`;
      setRead({ kind: 'read', establishment: e.data, type: t.data, unit });
    })().catch(() => (setRead({ kind: 'failed' }), setFormHidden(true)));
    return () => window.removeEventListener('hashchange', again);
  }, []);

  return (
    <div class="listing-grid">
      <div>
        <Alert />
        <div id="room">
          {read.kind === 'waiting' ? <p class="muted">…</p> : null}
          {read.kind === 'notFound' ? <p class="alert error">{T.notFound}</p> : null}
          {read.kind === 'failed' ? <p class="alert error">{T.network}</p> : null}
          {read.kind === 'read' ? (
            <RoomDetails
              establishment={read.establishment}
              type={read.type}
              unit={read.unit}
              establishmentId={establishmentId}
              unitsFact={unitsFact}
            />
          ) : null}
        </div>
      </div>
      <RoomStay
        copy={COPY[lang()]}
        type={read.kind === 'read' ? read.type : null}
        typeId={typeId}
        hidden={formHidden}
        ready={ready}
        onFree={(free, total) => setUnitsFact(T.freeOf.replace('{free}', free).replace('{total}', total))}
      />
    </div>
  );
}
