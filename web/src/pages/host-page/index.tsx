import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { fill, lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: { title: 'Les logements de l’hôte', lede: 'Réservez directement chez cet hôte, sur Akoste : sans commission.' },
  en: { title: 'The host’s homes', lede: 'Book straight from this host, on Akoste: no commission.' },
};

type Home = {
  id: string;
  title: string;
  city: string;
  coverPhoto?: string | null;
  rating?: { overall: number; count: number } | null;
  free?: boolean;
  nightlyPrice?: number;
  currency?: string;
};
type HostPage = { name: string; ownerName?: string | null; listings: Home[] };
type State =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed'; text: string } | { kind: 'read'; page: HostPage };

/** One home of the page: its cover, its title, its rating, its city, its price, opening the listing from the host's page. */
function HomeCard({ home: l }: { home: Home }) {
  const T = words();
  const money = (c: number | undefined, cur: string | undefined) =>
    new Intl.NumberFormat(T.locale, { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: 0 }).format(
      (c || 0) / 100,
    );
  return (
    <a
      class="card"
      href={`${T.listingPath}${S().keep ? S().keep + '&' : '?'}source=hostPage#${encodeURIComponent(l.id)}`}
    >
      <div class="cover">
        {l.coverPhoto ? (
          <img src={l.coverPhoto} alt="" loading="lazy" class="cover-photo" />
        ) : (
          <span aria-hidden="true">🏠</span>
        )}
      </div>
      <div class="row">
        <h3>{l.title}</h3>
        {l.rating && l.rating.count ? (
          <span class="rate">
            ★ {l.rating.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 })}{' '}
            <span class="muted">({l.rating.count})</span>
          </span>
        ) : null}
      </div>
      <div class="sub">{l.city}</div>
      <div class="price tabular">
        {l.free ? (
          <b>{T.free}</b>
        ) : (
          <>
            <b>{money(l.nightlyPrice, l.currency)}</b> <span class="muted">{T.aNight}</span>
          </>
        )}
      </div>
    </a>
  );
}

/**
 * A host's page, the direct channel (the site's former host-page.js, the direct-channel storm): the homes a host, or an organisation, shows at
 * one address of their own, /h/<name> (404.html brings the traveller here with the name after the hash). The page reads
 * GET /host-pages/{name}, which anyone may, and shows what it answers; each card opens the listing's page saying the traveller
 * came from the host's page, so the booking made there says so too.
 */
export default function HostPublicPage() {
  const T = words();
  const copy = COPY[lang()];
  const show = useAlert(state => state.show);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const name = decodeURIComponent(location.hash.replace(/^#/, ''));

  useEffect(() => {
    if (!S().api) return show('notice', T.prelaunch);
    if (!name) return show('error', T.noName);
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    setState({ kind: 'loading' });
    S()
      .call<HostPage>('/host-pages/' + encodeURIComponent(name))
      .then(
        r => {
          if (r.status === 404) return setState({ kind: 'failed', text: T.notFound });
          if (r.status !== 200 || !r.data) return setState({ kind: 'failed', text: T.network });
          const heading = r.data.ownerName || r.data.name;
          document.title = fill(T.documentTitle, { name: heading });
          setState({ kind: 'read', page: r.data });
        },
        () => setState({ kind: 'failed', text: T.network }),
      );
    return () => window.removeEventListener('hashchange', reload);
  }, [name, show, T]);

  const page = state.kind === 'read' ? state.page : null;
  return (
    <>
      <h1 id="title">{page ? page.ownerName || page.name : copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <Alert />
      <div id="page">
        {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {state.kind === 'failed' && <p class="alert error">{state.text}</p>}
        {page &&
          (page.listings.length ? (
            <>
              <h2>{T.homes}</h2>
              <div class="cards">
                {page.listings.map(l => (
                  <HomeCard key={l.id} home={l} />
                ))}
              </div>
            </>
          ) : (
            <p class="muted">{T.none}</p>
          ))}
      </div>
    </>
  );
}
