import { useEffect, useRef, useState } from 'preact/hooks';

import { KeptLink } from '@web/components/atoms/KeptLink';
import { Alert } from '@web/components/molecules/Alert';
import { DecisionForm, valueOf } from '@web/components/molecules/DecisionForm';
import { ListState } from '@web/components/molecules/ListState';
import { useCommand } from '@web/hooks/useCommand';
import { useSignedIn } from '@web/hooks/useSignedIn';
import { fill, lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    title: 'Vérifications en attente',
    lede: "Chaque demande avec ses documents. Vérifiez l'annonce avec une note de ce que vous avez contrôlé, ou refusez avec une raison que l'hôte lira. Les documents sont supprimés à la décision.",
    links: [
      ['../acting/', "Agir en tant qu'un compte →"],
      ['../reports/', 'Signalements et contestations →'],
      ['../terms/', "Conditions d'utilisation →"],
      ['../features/', 'Fonctionnalités réservées →'],
    ],
  },
  en: {
    title: 'Pending verifications',
    lede: 'Each request with its documents. Verify the listing with a note of what you checked, or refuse with a reason the host will read. The documents are deleted at the decision.',
    links: [
      ['../acting/', 'Act as an account →'],
      ['../reports/', 'Reports and appeals →'],
      ['../terms/', 'Terms of use →'],
      ['../features/', 'Reserved features →'],
    ],
  },
};

type VerificationDocument = { id: string; kind: string; name: string; type: string; size: number; sentAt: string };
type Request = {
  listingId: string;
  title: string;
  hostId: string;
  requestedAt: string;
  documents?: VerificationDocument[];
};
type Queue =
  { kind: 'loading' } | { kind: 'refused'; text: string } | { kind: 'empty' } | { kind: 'read'; items: Request[] };

/**
 * The administrators' queue of verification requests (the site's former admin.js): each request with its listing, its host, when it was asked
 * and its documents, opened one by one; verified with a note or refused with a reason the host reads, both decided at once by the
 * API; the documents are discarded with the decision (ADR 106), so the request leaves the queue.
 */
export default function AdminVerificationsPage() {
  const auth = useSignedIn();
  const copy = COPY[lang()];
  const T = words();
  const signOut = useSession(state => state.signOut);
  const [queue, setQueue] = useState<Queue>({ kind: 'loading' });
  const [count, setCount] = useState('');
  const [round, setRound] = useState(0);
  // The documents opened, by listing: their object URLs are revoked when the request is decided.
  const opened = useRef(new Map<string, string[]>());

  useEffect(() => {
    if (!auth) return;
    let gone = false;
    setQueue({ kind: 'loading' });
    S()
      .call<Request[]>('/admin/verification-requests', { auth })
      .then(r => {
        if (gone) return;
        if (r.status === 401) return signOut();
        if (r.status === 403) return setQueue({ kind: 'refused', text: T.notAnAdmin });
        if (r.status !== 200 || !r.data) return setQueue({ kind: 'refused', text: T.network });
        setCount(fill(T.count, { n: r.data.length }));
        setQueue(r.data.length ? { kind: 'read', items: r.data } : { kind: 'empty' });
      });
    return () => {
      gone = true;
    };
  }, [auth, round, signOut, T]);

  const decided = (listingId: string) => {
    (opened.current.get(listingId) || []).forEach(url => URL.revokeObjectURL(url));
    opened.current.delete(listingId);
    setRound(n => n + 1);
  };

  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      {copy.links.map(([href, text]) => (
        <p key={href}>
          <KeptLink class="link" href={href}>
            {text}
          </KeptLink>
        </p>
      ))}
      <p class="muted" id="count">
        {count}
      </p>
      <Alert />
      <div id="queue">
        {auth && queue.kind === 'loading' && <ListState kind="loading" text={T.loading} />}
        {queue.kind === 'refused' && <ListState kind="error" text={queue.text} />}
        {queue.kind === 'empty' && <ListState kind="empty" text={T.empty} />}
        {queue.kind === 'read' &&
          queue.items.map(item => (
            <RequestCard
              key={item.listingId}
              item={item}
              auth={auth!}
              opened={url => {
                const urls = opened.current.get(item.listingId) || [];
                opened.current.set(item.listingId, [...urls, url]);
              }}
              decided={() => decided(item.listingId)}
            />
          ))}
      </div>
    </div>
  );
}

type Viewed = { url: string; pdf: boolean };

function RequestCard({
  item,
  auth,
  opened,
  decided,
}: {
  item: Request;
  auth: string;
  opened(url: string): void;
  decided(): void;
}) {
  const T = words();
  const when = (iso: string) => S().when(iso, T.locale);
  const keep = S().keep;
  const id = encodeURIComponent(item.listingId);
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const signOut = useSession(state => state.signOut);
  const [viewed, setViewed] = useState<Viewed | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  // The bytes come with the token, so the page fetches them itself and shows them in the card.
  const openDocument = async (documentId: string) => {
    hide();
    setOpening(documentId);
    try {
      const response = await fetch(
        S().api + `/admin/listings/${id}/verification-documents/${encodeURIComponent(documentId)}`,
        { headers: { authorization: 'Bearer ' + auth } },
      );
      if (response.status === 401) return signOut();
      if (!response.ok) return show('error', response.status === 404 ? T.docGone : T.network);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      opened(url);
      setViewed({ url, pdf: blob.type === 'application/pdf' });
    } catch {
      show('error', T.network);
    } finally {
      setOpening(null);
    }
  };

  const decide = async (act: 'verify' | 'refuse', form: HTMLFormElement) => {
    const text = valueOf(form, act === 'verify' ? 'note' : 'reason');
    const made = await command(
      act === 'verify' ? `/admin/listings/${id}/verify` : `/admin/listings/${id}/verification/refuse`,
      { body: act === 'verify' ? { note: text } : { reason: text }, auth },
    );
    if (!made) return;
    show('ok', fill(act === 'verify' ? T.verified : T.refused, { title: item.title }));
    decided();
  };

  const documents = item.documents || [];
  return (
    <section class="auth-card listing-card" id={'req-' + item.listingId}>
      <div class="one-head">
        <div>
          <h2>{item.title}</h2>
          <p class="muted">
            {fill(T.askedOn, { when: when(item.requestedAt) })} · {T.host} <span class="tabular">{item.hostId}</span> ·{' '}
            <a href={`../../listing/${keep}#${id}`}>{T.seePage}</a> ·{' '}
            <a href={`../../listing-history/${keep}#${id}`} data-history="">
              {T.history}
            </a>
          </p>
        </div>
      </div>
      <ul class="doc-list">
        {documents.length ? (
          documents.map(d => (
            <li key={d.id}>
              <b>{T.kinds[d.kind] || d.kind}</b> · {d.name} · {d.type} · {Math.max(1, Math.round(d.size / 1024))} ko ·{' '}
              {when(d.sentAt)}{' '}
              <button
                class="linkbtn small-btn"
                type="button"
                data-doc={d.id}
                disabled={opening === d.id}
                onClick={() => void openDocument(d.id)}
              >
                {opening === d.id ? T.working : T.open}
              </button>
            </li>
          ))
        ) : (
          <li class="muted">{T.noDocs}</li>
        )}
      </ul>
      <div class="viewer" hidden={!viewed}>
        {viewed && (
          <>
            {viewed.pdf ? (
              <object data={viewed.url} type="application/pdf" class="doc-frame">
                {T.pdfFallback}
              </object>
            ) : (
              <img src={viewed.url} alt="" class="doc-image" />
            )}
            <p>
              <a href={viewed.url} target="_blank" rel="noopener">
                {T.openTab}
              </a>
            </p>
          </>
        )}
      </div>
      <DecisionForm
        summary={T.verify}
        act="verify"
        label={T.verifyBtn}
        primary
        onDecide={form => decide('verify', form)}
      >
        <div class="field">
          <label>{T.note}</label>
          <textarea name="note" rows={3} maxLength={500} required placeholder={T.notePlaceholder} />
        </div>
      </DecisionForm>
      <DecisionForm summary={T.refuse} act="refuse" label={T.refuseBtn} onDecide={form => decide('refuse', form)}>
        <div class="field">
          <label>{T.reason}</label>
          <textarea name="reason" rows={3} maxLength={500} required placeholder={T.reasonPlaceholder} />
        </div>
        <p class="muted small">{T.reasonHint}</p>
      </DecisionForm>
    </section>
  );
}
