import { memo } from 'preact/compat';
import { useLayoutEffect, useRef } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { HostBookingsTable } from '@web/components/organisms/HostBookingsTable';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHostBookings, type HostEntry } from '@web/stores/hostBookings';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    tabs: 'Mes réservations',
    traveller: 'En voyageur',
    host: 'En hôte',
    title: 'Réservations reçues',
    lede: 'Toutes les réservations de vos annonces sur une période : celles faites sur Akoste et les séjours pris ailleurs (Airbnb, Booking.com, à la main).',
    from: 'Du',
    to: 'Au',
    origin: 'Origine',
    all: 'Toutes',
    elsewhere: 'Ailleurs',
    show: 'Afficher',
  },
  en: {
    tabs: 'My bookings',
    traveller: 'As a traveller',
    host: 'As a host',
    title: 'Bookings received',
    lede: 'Every booking of your listings in a period: those made on Akoste and the stays taken elsewhere (Airbnb, Booking.com, by hand).',
    from: 'From',
    to: 'To',
    origin: 'Origin',
    all: 'All',
    elsewhere: 'Elsewhere',
    show: 'Show',
  },
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The range asked, and the origin shown. Drawn once and never again: on a French page api.js writes its date fields in figures,
 * wrapping each in an element of its own, which a second drawing would not know.
 */
const RangeForm = memo(function RangeForm({ copy }: { copy: (typeof COPY)['fr'] }) {
  const form = useRef<HTMLFormElement>(null);
  const field = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement | null;
  useLayoutEffect(() => {
    const T = words();
    const { show, hide } = useAlert.getState();
    const state = useHostBookings.getState();
    if (!S().api) return show('notice', T.prelaunch);
    const auth = S().token.get();
    const here = location.pathname + location.search + location.hash;
    const keep = S().keep;
    const login = '../login/' + (keep ? keep + '&' : '?') + 'next=' + encodeURIComponent(here);
    if (!auth) return void (location.href = login);
    // From the first of this month, a year ahead (the widest range the API reads, 365 nights): the stays under way and every
    // one to come, as the page first shows them. A display default, not a decision.
    const today = new Date();
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const last = new Date(first.getTime() + 365 * 24 * 60 * 60 * 1000);
    field('from')!.value = S().params.get('from') || iso(first);
    field('to')!.value = S().params.get('to') || iso(last);
    state.set({ range: () => ({ from: field('from')?.value ?? '', to: field('to')?.value ?? '' }) });

    const listings = async () => {
      const { titles } = useHostBookings.getState();
      if (titles) return;
      const r = await S().call<{ id: string; title: string }[]>('/listings/mine', { auth });
      state.set({ titles: new Map(r.status === 200 && Array.isArray(r.data) ? r.data.map(l => [l.id, l.title]) : []) });
    };
    const load = async () => {
      hide();
      state.set({ body: { kind: 'loading' } });
      const { from, to } = useHostBookings.getState().range();
      const r = await S().call<HostEntry[]>(
        '/hosts/me/bookings?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to),
        { auth },
      );
      if (r.status === 401) return (useSession.getState().signOut(false), (location.href = login));
      if (r.status === 403) return state.set({ body: { kind: 'notAHost' } });
      if (r.status === 400) {
        state.set({ body: { kind: 'empty' } });
        return show('error', T.badRange);
      }
      if (r.status !== 200) return state.set({ body: { kind: 'failed' } });
      await listings();
      state.set({ body: { kind: 'read', entries: r.data ?? [] } });
    };
    const submit = (e: Event) => {
      e.preventDefault();
      load().catch(() => show('error', T.network));
    };
    const el = form.current!;
    el.addEventListener('submit', submit);
    load().catch(() => show('error', T.network));
    return () => el.removeEventListener('submit', submit);
  }, []);
  return (
    <form id="range" class="range-form" novalidate ref={form}>
      <div class="field">
        <label for="from">{copy.from}</label>
        <input id="from" name="from" type="date" required />
      </div>
      <div class="field">
        <label for="to">{copy.to}</label>
        <input id="to" name="to" type="date" required />
      </div>
      <div class="field">
        <label for="origin">{copy.origin}</label>
        <select
          id="origin"
          name="origin"
          onChange={e => useHostBookings.getState().set({ origin: e.currentTarget.value })}
        >
          <option value="all">{copy.all}</option>
          <option value="akoste">Akoste</option>
          <option value="elsewhere">{copy.elsewhere}</option>
        </select>
      </div>
      <button class="pill-btn primary" type="submit">
        {copy.show}
      </button>
    </form>
  );
});

/**
 * The bookings a host received, for every listing they have, on one page (the site's former host-bookings.js): those made on Akoste and the
 * stays taken elsewhere, in the range asked (GET /hosts/me/bookings?from=&to=), with the listings' titles (GET /listings/mine).
 */
export default function HostBookingsPage() {
  const copy = COPY[lang()];
  return (
    <div class="account-col wide">
      <Alert />
      <section id="list">
        <nav class="sub-tabs" data-when="host" aria-label={copy.tabs}>
          <a href={'../bookings/' + S().keep} data-nav-keep>
            {copy.traveller}
          </a>
          <a href="../host-bookings/" aria-current="page">
            {copy.host}
          </a>
        </nav>
        <h1>{copy.title}</h1>
        <p class="lede">{copy.lede}</p>
        <RangeForm copy={copy} />
        <HostBookingsTable />
      </section>
    </div>
  );
}
