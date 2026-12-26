import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { AccountIdentity } from '@web/components/organisms/AccountIdentity';
import { AccountShortcuts } from '@web/components/organisms/AccountShortcuts';
import { AccountTermsCard } from '@web/components/organisms/AccountTermsCard';
import { AssistantsCard } from '@web/components/organisms/AssistantsCard';
import { ClosingCard, DataCard, SessionsCard } from '@web/components/organisms/AccountEndCards';
import { EmailVerificationCard } from '@web/components/organisms/EmailVerificationCard';
import { NoticeSettingsCard } from '@web/components/organisms/NoticeSettingsCard';
import { TraderCard } from '@web/components/organisms/TraderCard';
import { TwoFactorCard } from '@web/components/organisms/TwoFactorCard';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { unfold, unfoldFromAddress, useAccount } from '@web/stores/account';

const COPY = {
  fr: { title: 'Mon compte', lede: "Votre identité sur Akoste, et ce qu'il reste à faire." },
  en: { title: 'My account', lede: 'Your identity on Akoste, and what is left to do.' },
};

/**
 * My account (the site's former account.js, the site's former notices.js): who I am and the language of my notices, my email and its verification, the
 * terms, a host's trader information, two-factor sign-in, my sessions, the assistants acting for me, my notifications, my data and
 * closing the account; each card folds under its title.
 */
export default function AccountPage() {
  const T = words();
  const copy = COPY[lang()];
  const configured = Boolean(S().api);
  const show = useAlert(state => state.show);
  const { auth, refresh } = useAccount();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!configured) return void show('notice', T.prelaunch);
    if (!S().token.get()) {
      location.href = '../login/' + S().keep;
      return;
    }
    window.addEventListener('hashchange', unfoldFromAddress);
    void (async () => {
      if (!(await refresh())) return;
      // An email still to verify is what is left to do: its card opens by itself.
      if (!useAccount.getState().me?.emailVerified) unfold('verification');
      unfoldFromAddress();
      setReady(true);
    })();
    return () => window.removeEventListener('hashchange', unfoldFromAddress);
  }, [configured, refresh, show, T]);

  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <AccountShortcuts />
      <Alert />
      <AccountIdentity configured={configured} />
      <EmailVerificationCard configured={configured} />
      <AccountTermsCard />
      <TraderCard configured={configured} />
      <TwoFactorCard ready={ready} />
      <SessionsCard ready={ready} />
      <AssistantsCard />
      <NoticeSettingsCard auth={configured ? auth : null} />
      <DataCard ready={ready} />
      <ClosingCard ready={ready} />
    </div>
  );
}
