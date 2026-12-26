import { useCallback, useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Alert } from '@web/components/molecules/Alert';
import { PayoutsSection, ScheduleSection, TONE, failure } from '@web/components/organisms/payouts/PayoutParts';
import { ProviderParts } from '@web/components/organisms/payouts/ProviderParts';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { loginBackHere, useSignedInBackHere } from '@web/hooks/useSignedInBackHere';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: {
    title: 'Mes reversements',
    lede: "Votre compte de reversement, quand vous êtes payé, et ce qu'Akoste vous a versé.",
  },
  en: { title: 'My payouts', lede: 'Your payout account, when you are paid, and what Akoste paid you.' },
};

type View = { status: string };
type Account =
  | { kind: 'loading' }
  | { kind: 'notAHost' }
  | { kind: 'none' }
  | { kind: 'failed'; text: string }
  | { kind: 'opened'; view: View };

/**
 * My payouts, for a host (the site's former payouts.js, the payouts-page storm, ADR 148): the payout account at the provider, opened on a
 * button (POST /hosts/me/payout-account) and read with its state (GET /hosts/me/payout-account); its onboarding and its
 * management in this page; the schedule; and the payouts Akoste made, with what the host owes Akoste. The page decides nothing:
 * every state and refusal is the API's, in the page's words.
 */
export default function PayoutsPage() {
  const T = words();
  const copy = COPY[lang()];
  const auth = useSignedInBackHere(T.loginHref);
  const command = useCommand();
  const hide = useAlert(state => state.hide);
  const [opening, run] = useBusy();
  const [account, setAccount] = useState<Account>({ kind: 'loading' });
  const [round, setRound] = useState(0);

  const load = useCallback(async () => {
    if (!auth) return;
    setAccount({ kind: 'loading' });
    setRound(n => n + 1);
    const r = await S().call<View>('/hosts/me/payout-account', { auth });
    if (r.status === 401) {
      S().token.clear();
      location.href = loginBackHere(words().loginHref);
      return;
    }
    if (r.status === 403) return setAccount({ kind: 'notAHost' });
    if (r.status === 404) return setAccount({ kind: 'none' });
    if (r.status !== 200 || !r.data) return setAccount({ kind: 'failed', text: failure(r.data) });
    setAccount({ kind: 'opened', view: r.data });
  }, [auth]);
  useEffect(() => {
    void load();
  }, [load]);

  const open = () =>
    run(async () => {
      hide();
      const outcome = await command('/hosts/me/payout-account', { auth });
      if (outcome) void load();
    });

  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <Alert />
      <section class="auth-card" id="account">
        {auth && account.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {account.kind === 'notAHost' && (
          <div class="empty">
            <p>{T.notAHost}</p>
            <a class="pill-btn primary" href={T.signupHref}>
              {T.becomeHost}
            </a>
          </div>
        )}
        {account.kind === 'none' && (
          <>
            <p>{T.why}</p>
            <Button class="pill-btn primary" id="open" busy={opening} onClick={open}>
              {T.open}
            </Button>
          </>
        )}
        {account.kind === 'failed' && <p class="alert error">{account.text}</p>}
        {account.kind === 'opened' && (
          <p>
            <span class={['pill', TONE[account.view.status]].filter(Boolean).join(' ')}>
              {T.status[account.view.status] || account.view.status}
            </span>{' '}
            {T.statusNote[account.view.status] || ''}
          </p>
        )}
      </section>
      {auth && account.kind === 'opened' ? (
        <ProviderParts key={round} view={account.view} auth={auth} again={load} />
      ) : (
        <div id="provider" />
      )}
      {auth && account.kind === 'opened' ? (
        <ScheduleSection key={round} auth={auth} />
      ) : (
        <section class="auth-card" id="schedule" hidden />
      )}
      {auth && account.kind === 'opened' ? (
        <PayoutsSection key={round} auth={auth} />
      ) : (
        <section class="auth-card" id="payouts" hidden />
      )}
    </div>
  );
}
