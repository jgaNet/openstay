import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { MarkupText } from '@web/components/atoms/MarkupText';
import { Alert } from '@web/components/molecules/Alert';
import { PasswordField } from '@web/components/molecules/PasswordField';
import { useBusy } from '@web/hooks/useBusy';
import { useSaidCommand } from '@web/hooks/useSaidCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    title: 'Mot de passe oublié',
    lede: "Donnez l'e-mail de votre compte : nous vous envoyons un lien pour choisir un nouveau mot de passe.",
    email: 'E-mail',
    request: 'Recevoir un lien',
    password: 'Nouveau mot de passe',
    show: 'Afficher',
    hint: 'Au moins 8 caractères.',
    confirm: 'Confirmer le mot de passe',
    reset: 'Changer le mot de passe',
    remember: 'Vous vous en souvenez ? ',
    signIn: 'Se connecter',
  },
  en: {
    title: 'Forgot your password',
    lede: "Give your account's email: we send you a link to choose a new password.",
    email: 'Email',
    request: 'Get a link',
    password: 'New password',
    show: 'Show',
    hint: 'At least 8 characters.',
    confirm: 'Confirm the password',
    reset: 'Change the password',
    remember: 'Remember it? ',
    signIn: 'Sign in',
  },
};

/**
 * A forgotten password (the site's former account.js, ADR 128): without a link, the page asks for one by email; with the link the email carries
 * (#account=…&token=…, in the fragment so that it reaches no server's logs), it sets the new password.
 */
export default function ResetPage() {
  const T = words();
  const copy = COPY[lang()];
  const configured = Boolean(S().api);
  const { show, hide } = useAlert();
  const signOut = useSession(state => state.signOut);
  const command = useSaidCommand();
  const [asking, runAsk] = useBusy();
  const [setting, runSet] = useBusy();
  const [link] = useState(() => new URLSearchParams(location.hash.slice(1)));
  const accountId = link.get('account');
  const token = link.get('token');
  const withLink = configured && Boolean(accountId && token);
  const [done, setDone] = useState({ asked: false, set: false });
  const ask = useRef<HTMLFormElement>(null);
  const set = useRef<HTMLFormElement>(null);
  const field = (form: HTMLFormElement | null, name: string) => form?.elements.namedItem(name) as HTMLInputElement;

  useEffect(() => {
    if (!configured) return void show('notice', T.prelaunch);
    // The link opened where this page already was (the same tab): only the fragment changed, so the page reads it again.
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    if (withLink) field(set.current, 'password').focus();
    return () => window.removeEventListener('hashchange', reload);
  }, [configured, withLink, show, T]);

  const request = (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    void runAsk(async () => {
      const email = field(ask.current, 'email').value.trim();
      if (!email) return show('error', T.errors?.InvalidEmailFormat);
      const made = await command('/accounts/password/reset-request', { body: { email } });
      if (made) {
        setDone(was => ({ ...was, asked: true }));
        show('ok', <MarkupText text={T.sent} />);
      }
    });
  };
  const change = (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    void runSet(async () => {
      const password = field(set.current, 'password').value;
      if (password !== field(set.current, 'confirm').value) return show('error', T.mismatch);
      const made = await command('/accounts/password/reset', { body: { accountId, token, password } });
      if (made) {
        // Every session was signed out: the token this browser kept is no longer good.
        signOut(false);
        history.replaceState(null, '', location.pathname + location.search);
        setDone(was => ({ ...was, set: true }));
        show('ok', <MarkupText text={T.changed} />);
      }
    });
  };

  return (
    <section class="auth-card" aria-labelledby="title">
      <h1 id="title">{withLink ? T.setTitle : copy.title}</h1>
      <p class="lede" id="lede">
        {withLink ? T.setLede : copy.lede}
      </p>
      <Alert />
      <form id="form-request" noValidate ref={ask} onSubmit={request} hidden={withLink || done.asked}>
        <div class="field">
          <label for="email">{copy.email}</label>
          <input id="email" name="email" type="email" autocomplete="username" required inputMode="email" />
        </div>
        <Button class="submit" id="submit-request" type="submit" busy={asking} disabled={!configured}>
          {copy.request}
        </Button>
      </form>
      <form id="form-reset" noValidate ref={set} onSubmit={change} hidden={!withLink || done.set}>
        <div class="field">
          <label for="password">{copy.password}</label>
          <PasswordField
            id="password"
            name="password"
            autoComplete="new-password"
            minLength={8}
            label={copy.show}
            wired={configured}
          />
          <span class="hint">{copy.hint}</span>
        </div>
        <div class="field">
          <label for="confirm">{copy.confirm}</label>
          <input id="confirm" name="confirm" type="password" autocomplete="new-password" required minLength={8} />
        </div>
        <Button class="submit" id="submit-reset" type="submit" busy={setting} disabled={!configured}>
          {copy.reset}
        </Button>
      </form>
      <p class="switch">
        {copy.remember}
        <a href="../login/">{copy.signIn}</a>
      </p>
    </section>
  );
}
