import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Alert } from '@web/components/molecules/Alert';
import { MonthlyDonationCard, type MonthlyDonation } from '@web/components/molecules/MonthlyDonationCard';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: {
    title: 'Soutenir Akoste',
    lede: "Akoste ne prend aucune commission, ni au voyageur ni à l'hôte. Elle vit de dons, et publie chaque mois où va chaque euro.",
    give: 'Faire un don',
    signin: 'Connectez-vous pour faire un don et suivre vos dons mensuels.',
    signinLink: 'Se connecter',
    frequency: 'Fréquence',
    monthly: 'Chaque mois',
    once: 'Une fois',
    amount: 'Montant (€)',
    presets: ['5 €', '10 €', '20 €', '50 €'],
    atLeast: '1 € au moins.',
    public: 'Afficher mon nom parmi les donateurs',
    name: 'Nom affiché',
    fine: "Le paiement se fait sur la page du prestataire de paiement. Un don ne change jamais le classement d'une annonce.",
    mine: 'Mes dons mensuels',
    mineLede:
      'Arrêtez-les quand vous voulez ; un nouveau montant vaut à partir du mois suivant. Les mois déjà donnés restent donnés.',
    loading: 'Chargement…',
  },
  en: {
    title: 'Support Akoste',
    lede: 'Akoste takes no commission, from the traveller or from the host. It lives on donations, and publishes every month where each euro goes.',
    give: 'Give',
    signin: 'Sign in to give and to follow your monthly donations.',
    signinLink: 'Sign in',
    frequency: 'How often',
    monthly: 'Every month',
    once: 'Once',
    amount: 'Amount (€)',
    presets: ['€5', '€10', '€20', '€50'],
    atLeast: 'At least €1.',
    public: 'Show my name among the donors',
    name: 'Name shown',
    fine: "You pay on the payment provider's page. A donation never changes a listing's ranking.",
    mine: 'My monthly donations',
    mineLede:
      'Stop them whenever you like; a new amount counts from the next month. The months already given stay given.',
    loading: 'Loading…',
  },
};
const PRESETS = ['5', '10', '20', '50'];

/** The amount in euros as typed (a comma or a point), in cents; NaN when it is not a number. Whether it is enough is the API's. */
const cents = (text: string) => {
  const value = String(text || '')
    .trim()
    .replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : Number.NaN;
};
const loginHref = () => '../login/?next=' + encodeURIComponent(location.pathname) + S().keep.replace('?', '&');

type Mine = { kind: 'loading' } | { kind: 'failed' } | { kind: 'read'; donations: MonthlyDonation[] };

/** The account's monthly donations (GET /monthly-donations/mine), each stopped or given a new amount. */
function MyMonthlyDonations({ auth }: { auth: string }) {
  const [mine, setMine] = useState<Mine>({ kind: 'loading' });
  const { show, hide } = useAlert();
  const command = useCommand();
  const T = words();
  const list = async () => {
    const { status, data } = await S()
      .call<MonthlyDonation[]>('/monthly-donations/mine', { auth })
      .catch(() => ({ status: 0, data: null }));
    if (status === 401) return void (location.href = loginHref());
    setMine(status !== 200 || !Array.isArray(data) ? { kind: 'failed' } : { kind: 'read', donations: data });
  };
  useEffect(() => void list(), []);
  const path = (m: MonthlyDonation) => `/monthly-donations/${encodeURIComponent(m.id)}`;
  return (
    <div id="mine">
      {mine.kind === 'loading' && <p class="muted">{COPY[lang()].loading}</p>}
      {mine.kind === 'failed' && <p class="muted">{T.network}</p>}
      {mine.kind === 'read' && !mine.donations.length && <p class="muted">{T.labels.none}</p>}
      {mine.kind === 'read' &&
        mine.donations.map(m => (
          <MonthlyDonationCard
            key={m.id}
            donation={m}
            onStop={async () => {
              hide();
              const done = await command(path(m) + '/stop', { body: {}, auth });
              if (done) show('ok', T.labels.stopped);
              await list();
            }}
            onChange={text => {
              hide();
              const amount = cents(text);
              if (Number.isNaN(amount)) return show('error', T.notAnAmount);
              return (async () => {
                const done = await command(path(m) + '/change-amount', { body: { amount }, auth });
                if (done) show('ok', T.labels.changed);
                await list();
              })();
            }}
          />
        ))}
    </div>
  );
}

/**
 * Supporting Akoste (the site's former donate.js, ADR 139): a donation once (POST /donations) or every month (POST /monthly-donations), paid on
 * the provider's page the API answers; then the account's monthly donations. The page decides nothing.
 */
export default function DonatePage() {
  const copy = COPY[lang()];
  const T = words();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const [monthly, setMonthly] = useState(true);
  const [isPublic, setPublic] = useState(false);
  const amount = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const configured = Boolean(S().api);
  const auth = configured ? S().token.get() : null;
  useEffect(() => {
    if (S().params.get('returned') !== null) show('ok', T.thanks);
    if (!configured) show('notice', T.prelaunch);
  }, []);

  async function payUrl(path: string) {
    const until = Date.now() + 15000;
    while (Date.now() < until) {
      const { status, data } = await S().call<{ payUrl?: string }>(path, { auth: S().token.get() });
      // The provider's page, at an https address only (S.followable); another answer is no page to go to.
      if (status === 200 && data && data.payUrl) return S().followable(data.payUrl);
      await new Promise(r => setTimeout(r, 500));
    }
    return null;
  }

  const submit = (event: Event) => {
    event.preventDefault();
    hide();
    if (!S().token.get()) return void (location.href = loginHref());
    const cents_ = cents(amount.current?.value ?? '');
    if (Number.isNaN(cents_)) return show('error', T.notAnAmount);
    const body: { amount: number; public: boolean; name?: string } = { amount: cents_, public: isPublic };
    if (body.public) body.name = name.current?.value ?? '';
    void run(async () => {
      const path = monthly ? '/monthly-donations' : '/donations';
      const done = await command(path, { body, auth: S().token.get() });
      if (!done) return;
      // The provider's page is opened by a reaction, after the command answered: read until it is there.
      const page = await payUrl(path + '/' + encodeURIComponent((done.result as { id: string }).id));
      if (page) location.href = page;
      else show('notice', T.stillPending);
    });
  };

  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <Alert />

      <section class="auth-card" aria-labelledby="give-title">
        <h2 id="give-title">{copy.give}</h2>
        <p class="lede" id="signin" hidden={!configured || !!auth}>
          {copy.signin}{' '}
          <a id="signin-link" href={configured && !auth ? loginHref() : '../login/'}>
            {copy.signinLink}
          </a>
        </p>
        <form id="form-give" onSubmit={submit}>
          <fieldset class="field" style="border:0;padding:0;margin:0 0 14px">
            <legend style="font-weight:600;font-size:.92rem;margin-bottom:6px">{copy.frequency}</legend>
            <div class="chips-pick">
              <label class="chip-pick">
                <input
                  type="radio"
                  name="frequency"
                  value="monthly"
                  defaultChecked
                  disabled={!configured}
                  onChange={() => setMonthly(true)}
                />
                <span>{copy.monthly}</span>
              </label>
              <label class="chip-pick">
                <input
                  type="radio"
                  name="frequency"
                  value="once"
                  disabled={!configured}
                  onChange={() => setMonthly(false)}
                />
                <span>{copy.once}</span>
              </label>
            </div>
            <span class="hint" id="frequency-hint">
              {monthly ? T.monthlyHint : T.onceHint}
            </span>
          </fieldset>
          <div class="field">
            <label for="amount">{copy.amount}</label>
            <div class="chips-pick" style="margin-bottom:6px">
              {PRESETS.map((value, i) => (
                <button
                  key={value}
                  class="pill-btn"
                  type="button"
                  data-amount={value}
                  disabled={!configured}
                  onClick={() => {
                    if (!amount.current) return;
                    amount.current.value = value;
                    amount.current.focus();
                  }}
                >
                  {copy.presets[i]}
                </button>
              ))}
            </div>
            <input
              id="amount"
              name="amount"
              type="text"
              inputMode="decimal"
              autocomplete="off"
              required
              disabled={!configured}
              ref={amount}
            />
            <span class="hint">{copy.atLeast}</span>
          </div>
          <div class="field">
            <label style="font-weight:500">
              <input
                type="checkbox"
                name="public"
                disabled={!configured}
                onChange={e => setPublic(e.currentTarget.checked)}
              />{' '}
              {copy.public}
            </label>
          </div>
          <div class="field" id="name-field" hidden={!isPublic}>
            <label for="name">{copy.name}</label>
            <input
              id="name"
              name="name"
              type="text"
              maxLength={100}
              autocomplete="name"
              required={isPublic}
              disabled={!configured}
              ref={name}
            />
          </div>
          <Button class="pill-btn primary" id="give" type="submit" busy={busy} disabled={!configured}>
            {monthly ? T.giveMonthly : T.giveOnce}
          </Button>
          <p class="fine" style="text-align:left;margin-top:12px">
            {copy.fine}
          </p>
        </form>
      </section>

      <section class="auth-card" id="mine-card" aria-labelledby="mine-title" hidden={!auth}>
        <h2 id="mine-title">{copy.mine}</h2>
        <p class="lede">{copy.mineLede}</p>
        {auth ? (
          <MyMonthlyDonations auth={auth} />
        ) : (
          <div id="mine">
            <p class="muted">{copy.loading}</p>
          </div>
        )}
      </section>
    </div>
  );
}
