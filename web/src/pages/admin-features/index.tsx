import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { KeptLink } from '@web/components/atoms/KeptLink';
import { Alert } from '@web/components/molecules/Alert';
import { DecisionForm, valueOf } from '@web/components/molecules/DecisionForm';
import { ListState } from '@web/components/molecules/ListState';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { useSignedIn } from '@web/hooks/useSignedIn';
import { fill, lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    title: 'Fonctionnalités réservées',
    lede: "Une fonctionnalité financée par un client est écrite pour toute la communauté, et peut lui être réservée un temps : douze mois au plus. À sa date, elle s'ouvre à tous, pour de bon. La liste publique ne nomme jamais les clients.",
    publicList: 'La liste publique →',
  },
  en: {
    title: 'Reserved features',
    lede: 'A feature a client funds is written for the whole community, and may be reserved to it for a time: twelve months at most. On its date it opens to everyone, for good. The public list never names the clients.',
    publicList: 'The public list →',
  },
};

type Beneficiary = { kind: 'account' | 'organisation' | string; id: string };
type Feature = {
  feature: string;
  description: string;
  state: 'unreserved' | 'reserved' | 'open';
  until?: string;
  openedAt?: string;
  beneficiaries: Beneficiary[];
};
type List =
  { kind: 'loading' } | { kind: 'refused'; text: string } | { kind: 'empty' } | { kind: 'read'; items: Feature[] };

/** The emails of the accounts named, by id, and the id of the account an email names: what a beneficiary reads as. */
type Emails = Map<string, string | null>;

const day = (iso: string) => S().day(String(iso).slice(0, 10), words().locale);
/** A calendar day `months` months from today, on this device; the server decides on its own clock. */
const monthsAhead = (months: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
};
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

/**
 * The administrators' page of the reservable features (the site's former admin-features.js, ADR 223): each feature as it stands — never
 * reserved, reserved until a date to its beneficiaries, or open to everyone for good — and the decisions on it, each answered at
 * once by the API: reserve it, add or take out a beneficiary, extend the reservation, open it to everyone now.
 */
export default function AdminFeaturesPage() {
  const auth = useSignedIn();
  const copy = COPY[lang()];
  const T = words();
  const signOut = useSession(state => state.signOut);
  const [list, setList] = useState<List>({ kind: 'loading' });
  const [count, setCount] = useState('');
  const [round, setRound] = useState(0);
  const emails = useRef<Emails>(new Map());

  useEffect(() => {
    if (!auth) return;
    let gone = false;
    setList({ kind: 'loading' });
    (async () => {
      const r = await S().call<Feature[]>('/admin/features', { auth });
      if (gone) return;
      if (r.status === 401) return signOut();
      if (r.status === 403) return setList({ kind: 'refused', text: T.notAnAdmin });
      if (r.status !== 200 || !Array.isArray(r.data)) return setList({ kind: 'refused', text: T.network });
      const features = r.data;
      setCount(fill(T.count, { n: features.length }));
      if (!features.length) return setList({ kind: 'empty' });
      // The emails of the accounts named, read once each, so that a beneficiary reads as a person and not an id.
      await Promise.all(
        features
          .flatMap(f => f.beneficiaries)
          .filter(b => b.kind === 'account' && !emails.current.has(b.id))
          .map(async b => {
            const a = await S().call<{ email?: string }>('/admin/accounts/' + encodeURIComponent(b.id), { auth });
            emails.current.set(b.id, a.status === 200 && a.data && a.data.email ? a.data.email : null);
          }),
      );
      if (!gone) setList({ kind: 'read', items: features });
    })();
    return () => {
      gone = true;
    };
  }, [auth, round, signOut, T]);

  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <p>
        <KeptLink class="link" href="../../features/">
          {copy.publicList}
        </KeptLink>
      </p>
      <p class="muted" id="count">
        {count}
      </p>
      <Alert />
      <div id="features">
        {auth && list.kind === 'loading' && <ListState kind="loading" text={T.loading} />}
        {list.kind === 'refused' && <ListState kind="error" text={list.text} />}
        {list.kind === 'empty' && <ListState kind="empty" text={T.empty} />}
        {list.kind === 'read' &&
          list.items.map(f => (
            <FeatureCard
              key={f.feature}
              feature={f}
              auth={auth!}
              emails={emails.current}
              decided={() => setRound(n => n + 1)}
            />
          ))}
      </div>
    </div>
  );
}

function DateField({ name, label, hint }: { name: string; label: string; hint: string }) {
  return (
    <div class="field">
      <label>
        {label}
        <input type="date" name={name} required min={tomorrow()} max={monthsAhead(12)} />
      </label>
      <span class="hint">{hint}</span>
    </div>
  );
}

function FeatureCard({
  feature: f,
  auth,
  emails,
  decided,
}: {
  feature: Feature;
  auth: string;
  emails: Emails;
  decided(): void;
}) {
  const T = words();
  const command = useCommand();
  const show = useAlert(state => state.show);
  const signOut = useSession(state => state.signOut);

  const who = (b: Beneficiary) =>
    b.kind === 'account' && emails.get(b.id)
      ? fill(T.accountNamed, { email: emails.get(b.id)! })
      : fill(T.kinds[b.kind] || '{id}', { id: b.id });
  const stateOf =
    f.state === 'reserved'
      ? fill(T.states.reserved, { date: day(f.until!) })
      : f.state === 'open'
        ? fill(T.states.open, { date: f.openedAt ? day(f.openedAt) : '' })
        : T.states.unreserved;
  const path = (act: string) => `/admin/features/${encodeURIComponent(f.feature)}/${act}`;
  const done = (text: string, values: Record<string, string> = {}) => {
    show('ok', fill(text, { feature: f.description, ...values }));
    decided();
  };

  /** The id of the account with that email, or null once the page said why it has none. */
  const account = async (email: string): Promise<string | null> => {
    const r = await S().call<{ id: string; email: string }>('/admin/accounts?email=' + encodeURIComponent(email), {
      auth,
    });
    if (r.status === 401) return (signOut(), null);
    if (r.status === 403) return (show('error', T.errors?.NotAllowed), null);
    if (r.status === 404) return (show('error', fill(T.noAccount, { email })), null);
    if (r.status !== 200 || !r.data) return (show('error', T.network), null);
    emails.set(r.data.id, r.data.email);
    return r.data.id;
  };

  const lines = (text: string) =>
    text
      .split(/[\n,;]+/)
      .map(x => x.trim())
      .filter(Boolean);

  const until = (made: { result?: unknown }, form: HTMLFormElement) =>
    day(((made.result as { until?: string } | undefined)?.until || valueOf(form, 'until')) as string);

  return (
    <section class="auth-card listing-card feature-item" data-feature={f.feature}>
      <div class="one-head">
        <div>
          <h2>{f.description}</h2>
          <p class="muted">{f.feature}</p>
        </div>
      </div>
      <p class="feature-state">
        <b>{stateOf}</b>
      </p>
      {f.state === 'reserved' &&
        (f.beneficiaries.length ? (
          <>
            <p class="muted small">{T.beneficiaries}</p>
            <ul class="doc-list beneficiaries">
              {f.beneficiaries.map(b => (
                <BeneficiaryLine
                  key={b.kind + ':' + b.id}
                  label={who(b)}
                  named={b.kind + ':' + b.id}
                  onRemove={async () => {
                    const made = await command(
                      path(`beneficiaries/${encodeURIComponent(b.kind + ':' + b.id)}/remove`),
                      {
                        body: {},
                        auth,
                      },
                    );
                    if (made) done(T.removed, { who: who(b) });
                  }}
                />
              ))}
            </ul>
          </>
        ) : (
          <p class="muted">{T.noBeneficiary}</p>
        ))}
      {f.state === 'unreserved' && (
        <DecisionForm
          summary={T.reserve}
          act="reserve"
          label={T.reserveBtn}
          primary
          onDecide={async form => {
            const accounts = await Promise.all(lines(valueOf(form, 'accounts')).map(account));
            if (accounts.includes(null)) return;
            const beneficiaries = [
              ...accounts.map(id => ({ kind: 'account', id })),
              ...lines(valueOf(form, 'organisations')).map(id => ({ kind: 'organisation', id })),
            ];
            const made = await command(path('reserve'), {
              body: { beneficiaries, until: valueOf(form, 'until') },
              auth,
            });
            if (made) done(T.reserved, { date: until(made, form) });
          }}
        >
          <div class="field">
            <label>
              {T.accounts}
              <textarea name="accounts" rows={2} autocomplete="off" />
            </label>
          </div>
          <div class="field">
            <label>
              {T.organisations}
              <textarea name="organisations" rows={2} autocomplete="off" />
            </label>
          </div>
          <DateField name="until" label={T.until} hint={T.untilHint} />
        </DecisionForm>
      )}
      {f.state === 'reserved' && (
        <>
          <DecisionForm
            summary={T.add}
            act="add"
            label={T.addBtn}
            primary
            onDecide={async form => {
              const kind = valueOf(form, 'kind');
              const value = valueOf(form, 'value');
              const id = kind === 'account' ? await account(value) : value;
              if (!id) return;
              const made = await command(path('beneficiaries'), { body: { beneficiary: { kind, id } }, auth });
              if (made) done(T.added, { who: value });
            }}
          >
            <div class="field">
              <label>
                {T.kind}
                <select name="kind">
                  <option value="account">{T.kindAccount}</option>
                  <option value="organisation">{T.kindOrganisation}</option>
                </select>
              </label>
            </div>
            <div class="field">
              <label>
                {T.value}
                <input name="value" required autocomplete="off" />
              </label>
            </div>
          </DecisionForm>
          <DecisionForm
            summary={T.extend}
            act="extend"
            label={T.extendBtn}
            onDecide={async form => {
              const made = await command(path('extend'), { body: { until: valueOf(form, 'until') }, auth });
              if (made) done(T.extended, { date: until(made, form) });
            }}
          >
            <DateField name="until" label={T.newEnd} hint={T.extendHint} />
          </DecisionForm>
        </>
      )}
      {f.state !== 'open' && (
        <DecisionForm
          summary={T.open}
          act="open"
          label={T.openBtn}
          onDecide={async () => {
            const made = await command(path('open'), { body: {}, auth });
            if (made) done(T.opened);
          }}
        >
          <p class="alert error">{T.openWarning}</p>
        </DecisionForm>
      )}
    </section>
  );
}

function BeneficiaryLine({ label, named, onRemove }: { label: string; named: string; onRemove(): Promise<void> }) {
  const [busy, run] = useBusy();
  const hide = useAlert(state => state.hide);
  return (
    <li>
      <span>{label}</span>{' '}
      <Button
        class="pill-btn"
        data-remove={named}
        busy={busy}
        onClick={() =>
          run(async () => {
            hide();
            await onRemove();
          })
        }
      >
        {words().remove}
      </Button>
    </li>
  );
}
