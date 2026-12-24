import { useCallback, useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Pill } from '@web/components/atoms/Pill';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { statusWord, type Listing } from '@web/stores/host';

type Document = { kind: string; name: string; size: number; sentAt?: string };
type Verification = {
  status: 'none' | 'pending' | 'verified' | 'refused' | string;
  documents: Document[];
  verifiedAt?: string;
  requestedAt?: string;
  refusedAt?: string;
  refusalReason?: string;
};
type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'read'; v: Verification };

/** One of the two documents to send: what it is, whether it was sent, and the form that sends it as bytes. */
function DocumentRow({
  kind,
  sent,
  send,
}: {
  kind: string;
  sent: Document | undefined;
  send(kind: string, file: File): Promise<void>;
}) {
  const T = words();
  const [sending, run] = useBusy();
  const submit = (event: Event) => {
    event.preventDefault();
    const file = (event.currentTarget as HTMLFormElement).querySelector('input')?.files?.[0];
    if (!file) return;
    void run(() => send(kind, file));
  };
  return (
    <div class="doc-row">
      <div>
        <b>{T.kinds[kind]}</b>
        <div class="muted small">{T.kindHints[kind]}</div>
        <div class="doc-state" data-kind={kind}>
          {sent ? (
            <span class="doc-ok">
              ✓ {sent.name} · {Math.max(1, Math.round(sent.size / 1024))} ko
            </span>
          ) : (
            <span class="muted">{T.notSent}</span>
          )}
        </div>
      </div>
      <form class="doc-form" data-kind={kind} onSubmit={submit}>
        <input type="file" accept="application/pdf,image/jpeg,image/png" required aria-label={T.kinds[kind]} />
        <Button class="pill-btn" type="submit" busy={sending}>
          {sent ? T.replace : T.send}
        </Button>
      </form>
    </div>
  );
}

/**
 * Where the listing's verification stands (GET /listings/{id}/verification): the two documents to send
 * (POST /listings/{id}/verification-documents, the file as bytes), the request (POST /listings/{id}/verification-request), the
 * refusal's reason, the verification's date. The documents are read by an administrator only and discarded at the decision
 * (ADR 106); the page says so.
 */
export function VerificationTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const T = words();
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [asking, run] = useBusy();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const path = '/listings/' + encodeURIComponent(l.id);
  const when = (iso: string | undefined) => S().when(String(iso), T.locale);

  const load = useCallback(async () => {
    const r = await S().call<Verification>(path + '/verification', { auth });
    setState(r.status === 200 && r.data ? { kind: 'read', v: r.data } : { kind: 'failed' });
  }, [path, auth]);
  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === 'loading')
    return (
      <div class="verification">
        <p class="muted">{T.loading}</p>
      </div>
    );
  if (state.kind === 'failed')
    return (
      <div class="verification">
        <p class="alert error">{T.network}</p>
      </div>
    );
  const { v } = state;
  const docs = (kind: string) => v.documents.find(d => d.kind === kind);
  const pill = (status: string) => <Pill kind={`ver-${status}`}>{statusWord(status)}</Pill>;
  const canSend = v.status === 'none' || v.status === 'refused';

  const send = async (kind: string, file: File) => {
    hide();
    if (file.size > 5242880) return show('error', T.errors?.InvalidVerificationDocumentSize);
    const bytes = await file.arrayBuffer();
    const made = await command(
      path + '/verification-documents?kind=' + kind + '&name=' + encodeURIComponent(file.name),
      { raw: bytes, auth },
    );
    if (!made) return;
    show('ok', fill(T.sent, { name: file.name }));
    void load();
  };
  const ask = () =>
    run(async () => {
      hide();
      const made = await command(path + '/verification-request', { body: {}, auth });
      if (!made) return;
      show('ok', T.asked);
      void load();
    });

  return (
    <div class="verification">
      {v.status === 'verified' ? (
        <>
          <p>
            {pill('verified')} {fill(T.verifiedOn, { when: when(v.verifiedAt) })}
          </p>
          <p class="muted small">{T.verifiedNote}</p>
        </>
      ) : v.status === 'pending' ? (
        <>
          <p>
            {pill('pending')} {fill(T.pendingSince, { when: when(v.requestedAt) })}
          </p>
          <p class="muted small">{T.pendingNote}</p>
        </>
      ) : v.status === 'refused' ? (
        <>
          <p>
            {pill('refused')} {fill(T.refusedOn, { when: when(v.refusedAt) })}
          </p>
          <p class="alert notice">
            <b>{T.reason}</b> {v.refusalReason}
          </p>
          <p class="muted small">{T.refusedNote}</p>
        </>
      ) : (
        <>
          <p>
            {pill('none')} {T.noneYet}
          </p>
          <p class="muted small">{T.why}</p>
        </>
      )}
      {canSend ? (
        <>
          <div class="docs">
            <DocumentRow kind="identity" sent={docs('identity')} send={send} />
            <DocumentRow kind="home" sent={docs('home')} send={send} />
          </div>
          <p class="muted small">
            {T.fileRule} {T.privacy}
          </p>
          <div class="actions">
            <Button
              class="pill-btn primary"
              id={`ask-${l.id}`}
              busy={asking}
              disabled={!(docs('identity') && docs('home'))}
              onClick={ask}
            >
              {T.ask}
            </Button>
          </div>
        </>
      ) : v.status === 'pending' ? (
        <ul class="trust-list">
          {v.documents.map((d, i) => (
            <li class="ok" key={i}>
              {T.kinds[d.kind] || d.kind} : {d.name} ({when(d.sentAt)})
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
