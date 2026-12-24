import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { useBusy } from '@web/hooks/useBusy';
import { reason, useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useAccount } from '@web/stores/account';

const COPY = {
  fr: {
    sessions: 'Sessions',
    sessionsLede:
      'Une session reste ouverte trente jours sur chaque appareil où vous vous connectez. Si vous avez perdu un appareil ou un doute, déconnectez-les toutes : il faudra vous reconnecter partout.',
    sessionsEnd: 'Déconnecter toutes mes sessions',
    data: 'Vos données',
    dataLede: [
      "Tout ce qu'Akoste garde sur vous, dans un fichier JSON : compte, réservations, paiements, messages, avis. Voir la ",
      'politique de confidentialité',
      '.',
    ],
    export: 'Télécharger mes données',
    close: 'Fermer le compte',
    closeLede:
      "Votre e-mail et votre mot de passe sont effacés et vous ne pourrez plus vous connecter ; vos annonces sont archivées. Vos réservations et paiements passés restent, sans votre e-mail, pour la comptabilité. Impossible tant qu'un séjour est à venir.",
    closeButton: 'Fermer mon compte',
  },
  en: {
    sessions: 'Sessions',
    sessionsLede:
      'A session stays open thirty days on each device you sign in on. If you lost a device or have a doubt, sign them all out: you will sign in again everywhere.',
    sessionsEnd: 'Sign out all my sessions',
    data: 'Your data',
    dataLede: [
      'Everything Akoste keeps about you, in a JSON file: account, bookings, payments, messages, reviews. See the ',
      'privacy policy',
      '.',
    ],
    export: 'Download my data',
    close: 'Close the account',
    closeLede:
      'Your email and password are erased and you can no longer sign in; your listings are archived. Your past bookings and payments stay, without your email, for accounting. Not possible while a stay is to come.',
    closeButton: 'Close my account',
  },
};

/** Every session of the account ends, this one included (ADR 155): back to the sign-in. */
export function SessionsCard({ ready }: { ready: boolean }) {
  const L = words().labels;
  const copy = COPY[lang()];
  const auth = useAccount(state => state.auth);
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const end = () => {
    if (!ready || !confirm(L.sessionsConfirm)) return;
    void run(async () => {
      hide();
      if (await command('/accounts/me/sessions/end', { body: {}, auth })) {
        S().token.clear();
        show('ok', L.sessionsEnded);
        setTimeout(() => (location.href = '../login/' + S().keep), 2000);
      }
    });
  };
  return (
    <FoldCard fold="sessions" titleId="sessions-title" title={copy.sessions}>
      <p class="lede">{copy.sessionsLede}</p>
      <Button class="pill-btn" id="sessions-end" type="button" busy={busy} onClick={end}>
        {copy.sessionsEnd}
      </Button>
    </FoldCard>
  );
}

/** The account's data as one JSON file (ADR 51), saved by the browser. */
export function DataCard({ ready }: { ready: boolean }) {
  const L = words().labels;
  const copy = COPY[lang()];
  const auth = useAccount(state => state.auth);
  const { show, hide } = useAlert();
  const [busy, run] = useBusy();
  const download = () => {
    if (!ready) return;
    void run(async () => {
      hide();
      const r = await S().call<{ error?: string }>('/accounts/me/export', { auth });
      if (r.status !== 200) return show('error', reason(r.data?.error));
      const url = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: L.exportName });
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    });
  };
  return (
    <FoldCard fold="data" titleId="data-title" title={copy.data}>
      <p class="lede">
        {copy.dataLede[0]}
        <a href="../privacy/">{copy.dataLede[1]}</a>
        {copy.dataLede[2]}
      </p>
      <Button class="pill-btn" id="export" type="button" busy={busy} onClick={download}>
        {copy.export}
      </Button>
    </FoldCard>
  );
}

/** Closing the account (ADR 52): refused while a stay is to come; once closed, the token no longer signs in. */
export function ClosingCard({ ready }: { ready: boolean }) {
  const L = words().labels;
  const copy = COPY[lang()];
  const auth = useAccount(state => state.auth);
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const close = () => {
    if (!ready || !confirm(L.closeConfirm)) return;
    void run(async () => {
      hide();
      if (await command('/accounts/me/close', { body: {}, auth })) {
        S().token.clear();
        show('ok', L.closed);
        setTimeout(() => (location.href = '../' + S().keep), 2000);
      }
    });
  };
  return (
    <FoldCard fold="closing" titleId="close-title" title={copy.close}>
      <p class="lede">{copy.closeLede}</p>
      <Button class="pill-btn" id="close" type="button" busy={busy} onClick={close}>
        {copy.closeButton}
      </Button>
    </FoldCard>
  );
}
