import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { MarkupText } from '@web/components/atoms/MarkupText';
import { Alert } from '@web/components/molecules/Alert';
import { PasswordField } from '@web/components/molecules/PasswordField';
import { SignedBox } from '@web/components/molecules/SignedBox';
import { useBusy } from '@web/hooks/useBusy';
import { useSaidCommand } from '@web/hooks/useSaidCommand';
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
    chooseTitle: 'Choisir votre mot de passe',
    chooseLede: 'Ce mot de passe était temporaire. Choisissez le vôtre pour {email} : vous vous connecterez avec lui.',
    newPassword: 'Nouveau mot de passe',
    confirm: 'Confirmer le mot de passe',
    passwordHint: 'Au moins 8 caractères.',
    choose: 'Enregistrer et se connecter',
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
    chooseTitle: 'Choose your password',
    chooseLede: 'This password was temporary. Choose your own for {email}: you will sign in with it.',
    newPassword: 'New password',
    confirm: 'Confirm the password',
    passwordHint: 'At least 8 characters.',
    choose: 'Save and sign in',
  },
};

type Step = 'credentials' | 'code' | 'choose';

/**
 * Signing in (the site's former account.js), in two steps for an account with two-factor sign-in (request 77): the email and the password, then,
 * on a screen of its own, the code of the authenticator app (or a recovery code), sent with the email and the password kept from
 * the first step. Another account goes back to the first step. A temporary password, given by an invitation to a trip (ADR 237), is
 * answered PasswordChangeRequired: the person chooses their own on a third screen, which replaces it and signs them in with it.
 */
export default function LoginPage() {
  const T = words();
  const copy = COPY[lang()];
  const configured = Boolean(S().api);
  const { show, hide } = useAlert();
  const signIn = useSession(state => state.signIn);
  const signed = useSignedAlready();
  const [busy, run] = useBusy();
  const command = useSaidCommand();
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
    if (next === 'credentials') {
      field('code').value = '';
      field('newPassword').value = '';
      field('confirm').value = '';
    }
    setStep(next);
    setShown(n => n + 1);
  };
  useEffect(() => {
    if (shown) field(step === 'code' ? 'code' : step === 'choose' ? 'newPassword' : 'password').focus();
  }, [shown, step]);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    let next = step;
    if (step === 'choose') {
      await run(async () => {
        const email = field('email').value.trim();
        const password = field('newPassword').value;
        if (password !== field('confirm').value) return show('error', T.mismatch);
        const replaced = await command('/accounts/password/replace-temporary', {
          body: { email, temporaryPassword: field('password').value, password },
        });
        if (!replaced) return;
        const login = await S().call<{ token?: string }>('/accounts/login', {
          method: 'POST',
          body: { email, password },
        });
        if (login.status === 200 && login.data?.token) {
          signIn(login.data.token);
          show('ok', T.welcome);
          setTimeout(toAccount, 600);
        } else {
          field('password').value = '';
          next = 'credentials';
          show('error', T.badCredentials);
        }
      });
      if (next !== step) showStep(next);
      return;
    }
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
      } else if (login.status === 422 && login.data?.error === 'PasswordChangeRequired') {
        next = 'choose';
      } else if (login.status === 400) show('error', T.badShape);
      else show('error', <MarkupText text={reason(login.data?.error)} />);
    });
    if (next !== step || next === 'code') showStep(next);
  };

  const code = step === 'code';
  const choose = step === 'choose';
  return (
    <section class="auth-card" aria-labelledby="title">
      <h1 id="title">{code ? T.codeTitle : choose ? copy.chooseTitle : copy.title}</h1>
      <p class="lede" id="lede">
        {code ? T.codeLede.replace('{email}', email) : choose ? copy.chooseLede.replace('{email}', email) : copy.lede}
      </p>
      <Alert />
      <SignedBox signed={signed} copy={copy.signed} />
      <form id="form" noValidate ref={form} onSubmit={submit} hidden={Boolean(signed)}>
        <div id="credentials" hidden={code || choose}>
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
        <div id="choose" hidden={!choose}>
          <div class="field">
            <label for="newPassword">{copy.newPassword}</label>
            <PasswordField
              id="newPassword"
              name="newPassword"
              autoComplete="new-password"
              minLength={8}
              label={copy.show}
              wired={configured}
            />
            <span class="hint">{copy.passwordHint}</span>
          </div>
          <div class="field">
            <label for="confirm">{copy.confirm}</label>
            <input id="confirm" name="confirm" type="password" autocomplete="new-password" minLength={8} />
          </div>
        </div>
        <Button class="submit" id="submit" type="submit" busy={busy} disabled={!configured}>
          {code ? T.verify : choose ? copy.choose : copy.submit}
        </Button>
        <p class="switch" id="back-line" hidden={!code && !choose}>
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
      <p class="switch" hidden={code || choose}>
        <a href={configured ? carried('../reset/') : '../reset/'}>{copy.forgot}</a>
      </p>
      <p class="switch" hidden={code || choose}>
        {copy.none}
        <a href={configured ? carried('../signup/') : '../signup/'}>{copy.create}</a>
      </p>
    </section>
  );
}
