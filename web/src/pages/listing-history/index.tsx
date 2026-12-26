import { useEffect, useState } from 'preact/hooks';

import { Spinner } from '@web/components/atoms/Spinner';
import { Alert } from '@web/components/molecules/Alert';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: { eyebrow: 'Historique de l’annonce', title: 'Historique', filters: 'Filtrer l’historique' },
  en: { eyebrow: 'Listing history', title: 'History', filters: 'Filter the history' },
};

const ABOUTS = ['listing', 'booking', 'review', 'claim', 'report'];

type Entry = {
  fact: string;
  about: string;
  at?: string | null;
  by: { role: string; name?: string | null };
  details?: Record<string, any>;
};
type History = { title: string; readAs: string; entries: Entry[] };
type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'done' } | { kind: 'read'; history: History };

/** The words of a detail a label names: a mode, a visibility, an outcome, in the page's language when it has them. */
const said = (group: string, value: unknown): string => words().values?.[group]?.[String(value)] || String(value);

/** The sentence an entry reads as: the fact's label with its details filled in, or its public name for a fact the page does not know. */
function label(entry: Entry): string {
  const T = words();
  const known = T.facts?.[entry.fact];
  if (!known) return entry.fact;
  const d = entry.details || {};
  const text: string = typeof known === 'string' ? known : d.free === false ? known.off : known.on;
  return text
    .replace('{mode}', said('mode', d.mode))
    .replace('{visibility}', said('visibility', d.visibility))
    .replace('{language}', String(d.language || '').toUpperCase())
    .replace('{currency}', String(d.currency || ''))
    .replace('{outcome}', said('outcome', d.outcome))
    .replace('{rating}', d.rating === undefined ? '' : String(d.rating).replace('.', T.decimal))
    .replace('{reason}', String(d.reason || ''))
    .replace('{wording}', String(d.wording || ''));
}

/** Who did it, as the reader may know it: a named person with their role, Akoste, or a role alone. */
function author(by: Entry['by']): string {
  const T = words();
  if (by.role === 'akoste') return T.byAkoste;
  const role = T.roles?.[by.role] || by.role;
  return by.name ? T.byNamed.replace('{name}', by.name).replace('{role}', role) : T.byRole.replace('{role}', role);
}

/** The stay a booking entry is about, by its dates. */
function stay(entry: Entry): string {
  const T = words();
  const d = entry.details || {};
  if (entry.about !== 'booking' || !d.checkIn || !d.checkOut) return '';
  return T.stay
    .replace('{from}', S().day(String(d.checkIn), T.locale))
    .replace('{to}', S().day(String(d.checkOut), T.locale));
}

/** One entry: what happened, about what, by whom, when, and what it quotes when the reader may read it. */
function HistoryItem({ entry }: { entry: Entry }) {
  const T = words();
  const d = entry.details || {};
  const quoted = entry.fact === 'ListingReported' ? '' : d.reason || d.note;
  const during = stay(entry);
  return (
    <li class="history-item" data-about={entry.about} data-role={entry.by.role}>
      <span class="history-mark" aria-hidden="true" />
      <div class="history-text">
        <p class="history-fact">
          <strong>{label(entry)}</strong>
          {d.removed === true && (
            <>
              {' '}
              <span class="pill">{T.removed}</span>
            </>
          )}
        </p>
        <p class="history-meta">
          {T.about?.[entry.about] || entry.about} · {author(entry.by)}
          {during ? ` · ${during}` : ''}
          {entry.at && (
            <>
              {' · '}
              <time dateTime={entry.at} title={S().when(entry.at, T.locale)}>
                {new Date(entry.at).toLocaleTimeString(T.locale, { hour: '2-digit', minute: '2-digit' })}
              </time>
            </>
          )}
        </p>
        {quoted ? <q class="history-quote">{String(quoted)}</q> : null}
      </div>
    </li>
  );
}

/** The entries under the heading of their day, newest first, the undated ones last under their own heading. */
function Days({ entries }: { entries: Entry[] }) {
  const T = words();
  if (!entries.length) return <p class="notice-empty">{T.none}</p>;
  const days: { key: string; entries: Entry[] }[] = [];
  for (const entry of entries) {
    const key = entry.at ? entry.at.slice(0, 10) : '';
    const last = days[days.length - 1];
    if (last && last.key === key) last.entries.push(entry);
    else days.push({ key, entries: [entry] });
  }
  return (
    <>
      {days.map(({ key, entries: ofDay }) => (
        <section class="history-day" key={key}>
          <h2>{key ? S().day(key, T.locale) : T.undated}</h2>
          <ol class="history-list">
            {ofDay.map((entry, i) => (
              <HistoryItem key={i} entry={entry} />
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}

/**
 * A listing's history (the site's former listing-history.js, ADR 167): what happened at it, newest first, as the signed-in account reads it —
 * its host side, one of its travellers, or an administrator (GET /listings/{id}/history, the id after the #). The entries are
 * grouped by day, and can be narrowed to what they are about: the listing itself, its bookings, the reviews, the claims, the
 * reports.
 */
export default function ListingHistoryPage() {
  const T = words();
  const copy = COPY[lang()];
  const show = useAlert(state => state.show);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [about, setAbout] = useState('all');

  useEffect(() => {
    if (!S().api) return show('notice', T.prelaunch);
    const auth = S().token.get();
    if (!auth) {
      location.href = '../login/' + S().keep;
      return;
    }
    const listingId = decodeURIComponent(location.hash.slice(1));
    if (!listingId) return show('error', T.missing);
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    setState({ kind: 'loading' });
    void S()
      .call<History>('/listings/' + encodeURIComponent(listingId) + '/history', { auth })
      .catch(() => ({ status: 0, data: null }))
      .then(({ status, data }) => {
        setState({ kind: 'done' });
        if (status === 401) {
          location.href = '../login/' + S().keep;
          return;
        }
        if (status === 404) return show('error', T.notFound);
        if (status === 403) return show('error', T.notYours);
        if (status !== 200 || !data) return show('error', T.network);
        document.title = `${data.title} — ${T.pageTitle}`;
        setState({ kind: 'read', history: data });
      });
    return () => window.removeEventListener('hashchange', reload);
  }, [show, T]);

  const history = state.kind === 'read' ? state.history : null;
  const readAs = history ? T.readAs?.[history.readAs] || '' : '';
  const present = history ? ABOUTS.filter(a => history.entries.some(entry => entry.about === a)) : [];
  const filtered = present.length >= 2;
  return (
    <div class="account-col">
      <Alert />
      <p class="eyebrow">{copy.eyebrow}</p>
      <h1 id="history-title">{history ? history.title : copy.title}</h1>
      <p class="lede" id="read-as" hidden={!readAs}>
        {readAs}
      </p>
      <div class="chips history-filters" id="filters" role="group" aria-label={copy.filters} hidden={!filtered}>
        {filtered &&
          ['all', ...present].map(each => (
            <button
              type="button"
              class="chip"
              data-about={each}
              aria-pressed={each === about ? 'true' : 'false'}
              key={each}
              onClick={() => setAbout(each)}
            >
              {T.filters?.[each]}
            </button>
          ))}
      </div>
      <div id="history" aria-live="polite">
        {state.kind === 'loading' && (
          <p class="alert notice waiting" role="status">
            <Spinner />
            {T.loading}
          </p>
        )}
        {history && (
          <Days entries={about === 'all' ? history.entries : history.entries.filter(entry => entry.about === about)} />
        )}
      </div>
    </div>
  );
}
