import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Alert } from '@web/components/molecules/Alert';
import { PasswordField } from '@web/components/molecules/PasswordField';
import { SignedBox } from '@web/components/molecules/SignedBox';
import { useBusy } from '@web/hooks/useBusy';
import { reason } from '@web/hooks/useCommand';
import { useSignedAlready } from '@web/hooks/useSignedAlready';
import { lang, S, words } from '@web/lib/akoste';
import { carried, toAccount } from '@web/lib/signIn';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    title: 'Se connecter',
    lede: "Avec l'e-mail et le mot de passe de votre compte.",
    signed: { signedIn: 'Vous êtes connecté', account: 'Mon compte', signOut: 'Se déconnecter' },
    email: 'E-mail',
    password: 'Mot de passe',
    show: 'Afficher',
    code: 'Code de vérification',
    codeHint: 'Le code à six chiffres de votre application, ou un code de récupération.',
    submit: 'Se connecter',
    back: 'Utiliser un autre compte',
    forgot: 'Mot de passe oublié ?',
    none: 'Pas encore de compte ? ',
    create: 'Créer un compte',
  },
  en: {
    title: 'Sign in',
    lede: 'With the email and password of your account.',
    signed: { signedIn: 'You are signed in', account: 'My account', signOut: 'Sign out' },
    email: 'Email',
    password: 'Password',
    show: 'Show',
    code: 'Verification code',
    codeHint: 'The six-digit code from your app, or a recovery code.',
    submit: 'Sign in',
    back: 'Use another account',
    forgot: 'Forgot your password?',
    none: 'No account yet? ',
    create: 'Create one',
  },
};

type Step = 'credentials' | 'code';

/**
 * Signing in (the site's former account.js), in two steps for an account with two-factor sign-in (request 77): the email and the password, then,
 * on a screen of its own, the code of the authenticator app (or a recovery code), sent with the email and the password kept from
 * the first step. Another account goes back to the first step.
 */
export default function LoginPage() {
  const T = words();
  const copy = COPY[lang()];
  const configured = Boolean(S().api);
  const { show, hide } = useAlert();
  const signIn = useSession(state => state.signIn);
  const signed = useSignedAlready();
  const [busy, run] = useBusy();
  const form = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<Step>('credentials');
  const [email, setEmail] = useState('');
  // Bumped each time a step is shown, so that its field takes the focus again.
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (!configured) show('notice', T.prelaunch);
  }, [configured, show, T]);

  const field = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement;
  const showStep = (next: Step) => {
    setEmail(field('email').value.trim());
    if (next === 'credentials') field('code').value = '';
    setStep(next);
    setShown(n => n + 1);
  };
  useEffect(() => {
    if (shown) field(step === 'code' ? 'code' : 'password').focus();
  }, [shown, step]);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    let next = step;
    await run(async () => {
      const body: Record<string, string> = { email: field('email').value.trim(), password: field('password').value };
      const code = step === 'code' ? field('code').value.trim().replace(/\s+/g, '') : '';
      if (step === 'code' && !code) {
        field('code').focus();
        return show('error', T.needCode);
      }
      if (code) {
        if (/^[0-9]{6}$/.test(code)) body.code = code;
        else body.recoveryCode = code;
      }
      const login = await S().call<{ token?: string; twoFactorRequired?: boolean; error?: string }>('/accounts/login', {
        method: 'POST',
        body,
      });
      if (login.status === 200 && login.data?.token) {
        signIn(login.data.token);
        show('ok', T.welcome);
        setTimeout(toAccount, 600);
      } else if (login.status === 401 && login.data?.twoFactorRequired) {
        // Asked for the code: the second step. Given a code that does not prove the sign-in: the same step, said so.
        if (step === 'code') {
          field('code').value = '';
          show('error', T.wrongCode);
        }
        next = 'code';
      } else if (login.status === 401) {
        // Too many tries, or the password no longer holds: back to the first step.
        next = 'credentials';
        show('error', T.badCredentials);
      } else if (login.status === 400) show('error', T.badShape);
      else show('error', reason(login.data?.error));
    });
    if (next !== step || next === 'code') showStep(next);
  };

  const code = step === 'code';
  return (
    <section class="auth-card" aria-labelledby="title">
      <h1 id="title">{code ? T.codeTitle : copy.title}</h1>
      <p class="lede" id="lede">
        {code ? T.codeLede.replace('{email}', email) : copy.lede}
      </p>
      <Alert />
      <SignedBox signed={signed} copy={copy.signed} />
      <form id="form" noValidate ref={form} onSubmit={submit} hidden={Boolean(signed)}>
        <div id="credentials" hidden={code}>
          <div class="field">
            <label for="email">{copy.email}</label>
            <input id="email" name="email" type="email" autocomplete="username" required inputMode="email" />
          </div>
          <div class="field">
            <label for="password">{copy.password}</label>
            <PasswordField
              id="password"
              name="password"
              autoComplete="current-password"
              label={copy.show}
              wired={configured}
            />
          </div>
        </div>
        <div class="field" id="twofactor" hidden={!code}>
          <label for="code">{copy.code}</label>
          <input id="code" name="code" type="text" autocomplete="one-time-code" inputMode="numeric" required={code} />
          <span class="hint">{copy.codeHint}</span>
        </div>
        <Button class="submit" id="submit" type="submit" busy={busy} disabled={!configured}>
          {code ? T.verify : copy.submit}
        </Button>
        <p class="switch" id="back-line" hidden={!code}>
          <button
            class="linkbtn"
            id="back"
            type="button"
            onClick={() => {
              hide();
              showStep('credentials');
            }}
          >
            {copy.back}
          </button>
        </p>
      </form>
      <p class="switch" hidden={code}>
        <a href={configured ? carried('../reset/') : '../reset/'}>{copy.forgot}</a>
      </p>
      <p class="switch" hidden={code}>
        {copy.none}
        <a href={configured ? carried('../signup/') : '../signup/'}>{copy.create}</a>
      </p>
    </section>
  );
}
