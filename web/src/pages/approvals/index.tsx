import { Fragment } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { ApprovalDecision } from '@web/components/organisms/ApprovalDecision';
import { ApprovalIntention } from '@web/components/organisms/ApprovalIntention';
import { S, words } from '@web/lib/akoste';
import { beneficiary, day, money, when, type Approval } from '@web/lib/approval';
import { useAlert } from '@web/stores/alert';

type Read = Approval | { network: true } | { missing: true } | null;

const here = () => location.pathname + location.search + location.hash;
const toLogin = () => {
  location.href = '../login/' + (S().keep ? S().keep + '&' : '?') + 'next=' + encodeURIComponent(here());
};

/** The arguments the operation will run with, as the approval carries them (ADR 119). */
function Arguments({ approval: a }: { approval: Approval }) {
  const T = words();
  const args = a.arguments && typeof a.arguments === 'object' ? Object.entries(a.arguments) : [];
  if (!args.length) return null;
  const value = (k: string, v: unknown): string =>
    /^beneficiar(y|ies)$/.test(k) && T.beneficiaryKinds
      ? (Array.isArray(v) ? v : [v]).map(beneficiary).join(', ')
      : /amount|price|fee/i.test(k) && typeof v === 'number'
        ? money(v, String((a.arguments && a.arguments.currency) || 'EUR'))
        : /^check(In|Out)$|date$|^until$/i.test(k) && typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v)
          ? day(v.slice(0, 10))
          : typeof v === 'object'
            ? JSON.stringify(v)
            : String(v);
  return (
    <dl class="approval-args">
      {args
        .filter(([k]) => k !== 'currency')
        .map(([k, v]) => (
          <Fragment key={k}>
            <dt>{T.argNames[k] || k}</dt>
            <dd>{value(k, v)}</dd>
          </Fragment>
        ))}
    </dl>
  );
}

/**
 * An approval's page (the site's former approvals.js, ADR 100): an assistant acting for the person asked to run an operation that engages them,
 * and the person grants it here, signed in, on Akoste's own page — never in the assistant. The page reads the approval among the
 * account's, shows what it is about, and grants it, which runs the operation at once (ADR 119): the page follows it to its outcome,
 * offers to try again after a rule refused it, and lets the person say no instead.
 */
export default function ApprovalsPage() {
  const T = words();
  const show = useAlert(state => state.show);
  const [id] = useState(() => decodeURIComponent(location.hash.replace(/^#/, '')));
  const [auth] = useState(() => S().token.get());
  const [state, setState] = useState<{ kind: 'none' } | { kind: 'loading' } | { kind: 'read'; read: Read }>({
    kind: 'none',
  });

  // The approval as its account reads it, among its own.
  const read = useCallback(async (): Promise<Read> => {
    const r = await S().call<Approval[]>('/accounts/me/approvals', { auth });
    if (r.status === 401) {
      S().token.clear();
      toLogin();
      return null;
    }
    if (r.status !== 200 || !Array.isArray(r.data)) return { network: true };
    return r.data.find(x => x.id === id) || { missing: true };
  }, [auth, id]);

  useEffect(() => {
    if (!S().api) return void show('notice', T.prelaunch);
    if (!id) return void show('error', T.noId);
    if (!auth) return void toLogin();
    setState({ kind: 'loading' });
    void read().then(a => setState({ kind: 'read', read: a }));
  }, [id, auth, read, show, T]);

  const a = state.kind === 'read' ? state.read : null;
  return (
    <div class="account-col">
      <Alert />
      <div id="approval">
        {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {a && 'network' in a && <p class="alert error">{T.network}</p>}
        {a && 'missing' in a && <p class="alert error">{T.notYours}</p>}
        {a && 'id' in a && auth && (
          <>
            <p class="kicker">{T.kicker}</p>
            <h1>{T.operations[a.operation] || a.operation}</h1>
            <p class="muted">
              {a.client ? T.askedBy.replace('{client}', a.client.name || T.anAssistant) : T.askedByYou} ·{' '}
              {T.askedAt.replace('{when}', when(a.requestedAt))}
            </p>
            <ApprovalIntention approval={a} auth={auth} />
            <Arguments approval={a} />
            {T.effects[a.operation] && (
              <p class={`alert ${(T.final as string[]).includes(a.operation) ? 'error' : 'notice'} effect`}>
                {T.effects[a.operation]}
              </p>
            )}
            <ApprovalDecision approval={a} auth={auth} read={read} />
          </>
        )}
      </div>
    </div>
  );
}
