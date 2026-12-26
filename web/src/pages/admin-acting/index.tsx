import { useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Alert } from '@web/components/molecules/Alert';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { useSignedInReturning } from '@web/hooks/useSignedInReturning';
import { fill, lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    title: "Agir en tant qu'un compte",
    lede: "Pour intervenir sur un compte quand il le faut : retrouvez-le par son e-mail, donnez la raison, et agissez en son nom pendant une heure. Le compte est prévenu par e-mail ; tout est inscrit au journal d'audit.",
  },
  en: {
    title: 'Act as an account',
    lede: 'To step in on an account when needed: find it by its email, give the reason, and act on its behalf for an hour. The account is told by email; everything is in the audit log.',
  },
};

type ActingSession = { id: string; token: string; accountId: string; email?: string; endsAt: string };
type Acting = {
  get(): ActingSession | null;
  start(session: ActingSession, adminToken: string): void;
  stop(): Promise<void>;
};
type Account = { id: string; email: string; roles?: string[]; twoFactor?: boolean; suspended?: boolean };

const acting = (): Acting => S().acting as Acting;

/**
 * An administrator takes control of an account (the site's former acting.js, ADR 125): finds it by its email, gives a reason, and acts as it
 * for an hour, on every page of the site. Already acting as someone, the page offers to stop.
 */
export default function AdminActingPage() {
  const auth = useSignedInReturning(() => location.pathname);
  const copy = COPY[lang()];
  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <Alert />
      <div id="acting">{auth && (acting().get() ? <AlreadyActing /> : <FindAccount auth={auth} />)}</div>
    </div>
  );
}

/** Already acting as someone: this page is the administrator's, not the account's. */
function AlreadyActing() {
  const T = words();
  const current = acting().get()!;
  const [busy, run] = useBusy();
  return (
    <>
      <p class="alert notice">{fill(T.already, { email: current.email || current.accountId })}</p>
      <div class="actions">
        <Button
          class="pill-btn primary"
          id="stop"
          busy={busy}
          onClick={() =>
            run(async () => {
              await acting().stop();
              location.reload();
            })
          }
        >
          {T.stop}
        </Button>
      </div>
    </>
  );
}

function FindAccount({ auth }: { auth: string }) {
  const T = words();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const signOut = useSession(state => state.signOut);
  const [busy, run] = useBusy();
  const [found, setFound] = useState<Account | null>(null);
  return (
    <>
      <form
        id="find"
        class="auth-card"
        noValidate
        onSubmit={event => {
          event.preventDefault();
          const email = (event.currentTarget.elements.namedItem('email') as HTMLInputElement).value.trim();
          void run(async () => {
            hide();
            setFound(null);
            const r = await S().call<Account>('/admin/accounts?email=' + encodeURIComponent(email), { auth });
            if (r.status === 401) return signOut();
            if (r.status === 403) return show('error', T.errors?.NotAllowed);
            if (r.status === 404) return show('error', T.noAccount);
            if (r.status !== 200 || !r.data) return show('error', T.network);
            setFound(r.data);
          });
        }}
      >
        <div class="field">
          <label for="email">{T.email}</label>
          <input id="email" name="email" type="email" autocomplete="off" required />
        </div>
        <Button class="pill-btn primary" type="submit" busy={busy}>
          {T.find}
        </Button>
      </form>
      <div id="found">{found && <StartActing key={found.id} account={found} auth={auth} />}</div>
    </>
  );
}

function StartActing({ account: a, auth }: { account: Account; auth: string }) {
  const T = words();
  const command = useCommand();
  const hide = useAlert(state => state.hide);
  const [busy, run] = useBusy();
  const roles = (a.roles || []).map(x => T.roles[x] || x).join(', ');
  return (
    <section class="auth-card">
      <h2>{a.email}</h2>
      <p class="muted">
        {roles}
        {a.twoFactor ? ' · ' + T.twoFactor : ''}
        {a.suspended ? ' · ' + T.suspended : ''}
      </p>
      <form
        id="start"
        noValidate
        onSubmit={event => {
          event.preventDefault();
          const reason = (event.currentTarget.elements.namedItem('reason') as HTMLTextAreaElement).value.trim();
          void run(async () => {
            hide();
            const made = await command('/admin/acting', { body: { accountId: a.id, reason }, auth });
            if (!made) return;
            const session = made.result as { id: string; token: string; endsAt: string };
            acting().start(
              { id: session.id, token: session.token, accountId: a.id, email: a.email, endsAt: session.endsAt },
              auth,
            );
            location.href = new URL('../../account/', location.href).href + S().keep;
          });
        }}
      >
        <div class="field">
          <label for="reason">{T.reason}</label>
          <textarea
            id="reason"
            name="reason"
            rows={3}
            minLength={10}
            maxLength={500}
            required
            placeholder={T.reasonHint}
          />
        </div>
        <p class="alert notice">{T.warning}</p>
        <Button class="pill-btn primary" type="submit" busy={busy}>
          {T.start}
        </Button>
      </form>
    </section>
  );
}
