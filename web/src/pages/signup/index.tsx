import { useEffect, useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Alert } from '@web/components/molecules/Alert';
import { PasswordField } from '@web/components/molecules/PasswordField';
import { SignedBox } from '@web/components/molecules/SignedBox';
import { useBusy } from '@web/hooks/useBusy';
import { useSaidCommand } from '@web/hooks/useSaidCommand';
import { useSignedAlready } from '@web/hooks/useSignedAlready';
import { lang, S, words } from '@web/lib/akoste';
import { carried, toAccount } from '@web/lib/signIn';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

const COPY = {
  fr: {
    title: 'Créer un compte',
    lede: "Voyageur, hôte, ou les deux. Gratuit, sans commission, sans frais d'annonce.",
    signed: { signedIn: 'Vous êtes connecté', account: 'Mon compte', signOut: 'Se déconnecter' },
    email: 'E-mail',
    password: 'Mot de passe',
    show: 'Afficher',
    hint: 'Au moins 8 caractères.',
    confirm: 'Confirmez le mot de passe',
    iAm: 'Je suis',
    roles: [
      ['traveller', 'Voyageur', 'Je cherche et je réserve des logements.'],
      ['host', 'Hôte', 'Je loue une chambre, un appartement ou une maison.'],
    ],
    adult: ["J'ai 18 ans ou plus et j'accepte les ", "conditions d'utilisation"],
    submit: 'Créer mon compte',
    fine: 'Vous accepterez la version en vigueur des conditions depuis votre compte, avant de réserver ou de publier une annonce.',
    already: 'Déjà un compte ? ',
    signIn: 'Se connecter',
  },
  en: {
    title: 'Create an account',
    lede: 'Traveller, host, or both. Free, no commission, no listing fee.',
    signed: { signedIn: 'You are signed in', account: 'My account', signOut: 'Sign out' },
    email: 'Email',
    password: 'Password',
    show: 'Show',
    hint: 'At least 8 characters.',
    confirm: 'Confirm the password',
    iAm: 'I am a',
    roles: [
      ['traveller', 'Traveller', 'I search for and book homes.'],
      ['host', 'Host', 'I let a room, a flat or a house.'],
    ],
    adult: ['I am 18 or older and accept the ', 'terms of use'],
    submit: 'Create my account',
    fine: 'You will accept the version of the terms in force from your account, before booking or publishing a listing.',
    already: 'Already have an account? ',
    signIn: 'Sign in',
  },
};

/** Signing up (the site's former account.js): an email, a password twice, the roles, and the declaration of being 18 or older; then signed in. */
export default function SignupPage() {
  const T = words();
  const copy = COPY[lang()];
  const configured = Boolean(S().api);
  const { show, hide } = useAlert();
  const signIn = useSession(state => state.signIn);
  const command = useSaidCommand();
  const signed = useSignedAlready();
  const [busy, run] = useBusy();
  const form = useRef<HTMLFormElement>(null);
  const role = S().params.get('role');

  useEffect(() => {
    if (!configured) show('notice', T.prelaunch);
  }, [configured, show, T]);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!configured || !form.current) return;
    hide();
    const f = form.current;
    const field = (name: string) => f.elements.namedItem(name) as HTMLInputElement;
    await run(async () => {
      const email = field('email').value.trim();
      const password = field('password').value;
      const roles = [...f.querySelectorAll<HTMLInputElement>('input[name=roles]:checked')].map(c => c.value);
      if (!roles.length) return show('error', T.errors?.InvalidRoles);
      // Accepting the terms is declaring one's age (terms, article 3.1): the box is ticked, or nothing is sent.
      if (!field('adult').checked) return show('error', T.errors?.NotAdult);
      if (field('confirm').value !== password) return show('error', T.mismatch);
      const made = await command('/accounts', {
        body: { email, password, roles, language: document.documentElement.lang },
      });
      if (!made) return;
      const login = await S().call<{ token?: string }>('/accounts/login', {
        method: 'POST',
        body: { email, password },
      });
      if (login.status === 200 && login.data?.token) {
        signIn(login.data.token);
        show('ok', T.created);
        setTimeout(toAccount, 900);
      } else show('ok', T.createdSignIn);
    });
  };

  return (
    <section class="auth-card" aria-labelledby="title">
      <h1 id="title">{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <Alert />
      <SignedBox signed={signed} copy={copy.signed} />
      <form id="form" noValidate ref={form} onSubmit={submit} hidden={Boolean(signed)}>
        <div class="field">
          <label for="email">{copy.email}</label>
          <input id="email" name="email" type="email" autocomplete="email" required inputMode="email" />
        </div>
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
          <PasswordField
            id="confirm"
            name="confirm"
            autoComplete="new-password"
            minLength={8}
            label={copy.show}
            wired={configured}
          />
        </div>
        <fieldset class="field" style="border:0;padding:0;margin:0 0 14px">
          <legend style="font-weight:600;font-size:.92rem;margin-bottom:6px">{copy.iAm}</legend>
          <div class="roles">
            {copy.roles.map(([value, name, what]) => (
              <label class="role" key={value}>
                <input
                  type="checkbox"
                  name="roles"
                  value={value}
                  defaultChecked={value === 'traveller' || (configured && value === role)}
                />
                <span>
                  <b>{name}</b>
                  <span>{what}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <label class="field" style="display:flex;gap:10px;align-items:flex-start;font-size:.92rem">
          <input type="checkbox" name="adult" id="adult" required style="margin-top:3px" />
          <span>
            {copy.adult[0]}
            <a href="../terms/">{copy.adult[1]}</a>
          </span>
        </label>
        <Button class="submit" id="submit" type="submit" busy={busy} disabled={!configured}>
          {copy.submit}
        </Button>
        <p class="fine">{copy.fine}</p>
      </form>
      <p class="switch">
        {copy.already}
        <a href={configured ? carried('../login/') : '../login/'}>{copy.signIn}</a>
      </p>
    </section>
  );
}
