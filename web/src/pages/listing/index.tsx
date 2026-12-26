import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { ListingDetails } from '@web/components/organisms/ListingDetails';
import { ListingStay, type StayCopy } from '@web/components/organisms/ListingStay';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useListing } from '@web/stores/listing';

const COPY: Record<'fr' | 'en', StayCopy> = {
  fr: {
    title: 'Votre séjour',
    checkIn: 'Arrivée',
    checkOut: 'Départ',
    guests: 'Voyageurs',
    children: 'dont enfants',
    code: 'Code promo',
    submit: 'Voir le prix complet',
  },
  en: {
    title: 'Your stay',
    checkIn: 'Check-in',
    checkOut: 'Check-out',
    guests: 'Guests',
    children: 'of which children',
    code: 'Promo code',
    submit: 'See the full price',
  },
};

type Shown = { kind: 'waiting' } | { kind: 'notFound'; login: string | null } | { kind: 'failed' } | { kind: 'shown' };

/**
 * A listing's page (the site's former listing.js): what the host declared (GET /listings/{id}), its reviews, the nights and the price of a
 * stay for anyone, then, signed in, the quote and the booking made from it. The page decides nothing: a stay the listing does not
 * take is refused by the rule's name. A listing of a demo host is badged, its price still read, and no quote is offered.
 */
export default function ListingPage() {
  const T = words();
  const id = location.hash.replace(/^#/, '');
  // Where the traveller came from (the direct-channel storm): a host's page, a host's widget or the search, as the link that
  // brought them says; anything else, or nothing, is a link. It stays in the address and goes with the booking.
  const source = ['hostPage', 'widget', 'search'].includes(S().params.get('source') ?? '')
    ? (S().params.get('source') as string)
    : 'link';
  const show = useAlert(state => state.show);
  const { listing, eventLabels, loaded, hideForm } = useListing();
  const [shown, setShown] = useState<Shown>({ kind: 'waiting' });
  const ready = Boolean(S().api || S().demo) && Boolean(id);

  useLayoutEffect(() => {
    if (!S().api && !S().demo) {
      show('notice', T.prelaunch);
      return hideForm();
    }
    if (S().demo) show('notice', T.demo);
    if (!id) show('error', T.noId);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let gone = false;
    const load = async (): Promise<void> => {
      // Signed in, the host reads their own listing before it is published: the page is then its preview.
      const auth = S().token.get() || undefined;
      const r = await S()
        .call<any>('/listings/' + encodeURIComponent(id), { auth })
        .catch(() => ({ status: 0, data: null }));
      if (gone) return;
      // A token that is no longer good reads the page as anyone does.
      if (r.status === 401 && auth) {
        S().token.clear();
        return load();
      }
      if (r.status === 404 && !auth) {
        const here = location.pathname + location.search + location.hash;
        setShown({
          kind: 'notFound',
          login: '../login/' + (S().keep ? S().keep + '&' : '?') + 'next=' + encodeURIComponent(here),
        });
        return hideForm();
      }
      if (r.status === 404) return (setShown({ kind: 'notFound', login: null }), hideForm());
      if (r.status !== 200) return (setShown({ kind: 'failed' }), hideForm());
      const l = r.data;
      document.title = `${l.title} — Akoste`;
      let labels = new Map<string, string>();
      if (l.eventVenue) {
        const types = await S()
          .call<any[]>('/event-types', { language: T.locale })
          .catch(() => ({ status: 0, data: null }));
        if (types.status === 200 && Array.isArray(types.data)) labels = new Map(types.data.map(t => [t.name, t.label]));
      }
      if (gone) return;
      loaded(l, labels);
      setShown({ kind: 'shown' });
    };
    void load();
    return () => {
      gone = true;
    };
  }, []);

  return (
    <div class="listing-grid">
      <div>
        <Alert />
        <div id="listing">
          {shown.kind === 'waiting' ? <p class="muted">…</p> : null}
          {shown.kind === 'notFound' ? (
            <p class="alert error">
              {T.notFound}
              {shown.login ? (
                <>
                  {' '}
                  <a href={shown.login}>{T.signInToPreview}</a>
                </>
              ) : null}
            </p>
          ) : null}
          {shown.kind === 'failed' ? <p class="alert error">{T.network}</p> : null}
          {shown.kind === 'shown' && listing ? (
            <ListingDetails listing={listing} id={id} eventLabels={eventLabels} />
          ) : null}
        </div>
      </div>
      <ListingStay id={id} copy={COPY[lang()]} source={source} />
    </div>
  );
}
