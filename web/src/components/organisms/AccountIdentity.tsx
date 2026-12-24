import { useEffect, useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { secondProof, useAccount } from '@web/stores/account';

const LANGUAGES = [
  ['fr', 'Français'],
  ['en', 'English'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['it', 'Italiano'],
  ['nl', 'Nederlands'],
  ['pt', 'Português'],
];

const COPY = {
  fr: {
    title: 'Identité',
    email: 'E-mail',
    roles: 'Rôles',
    language: 'Langue des notifications',
    save: 'Enregistrer',
    change: "Changer d'e-mail",
    changeLede:
      "Votre mot de passe (et, si la double authentification est activée, un code) confirme que c'est bien vous. La nouvelle adresse sera à vérifier, l'ancienne est prévenue par e-mail, et vos autres sessions sont déconnectées.",
    newEmail: 'Nouvel e-mail',
    password: 'Mot de passe actuel',
    code: "Code de l'application d'authentification, ou code de secours",
  },
  en: {
    title: 'Identity',
    email: 'Email',
    roles: 'Roles',
    language: 'Language of notices',
    save: 'Save',
    change: 'Change email',
    changeLede:
      'Your password (and, with two-factor authentication on, a code) confirms it is you. The new address is to be verified, the old one is told by email, and your other sessions are signed out.',
    newEmail: 'New email',
    password: 'Current password',
    code: 'Authenticator app code, or recovery code',
  },
};

/** Who the account is (its email, its roles), the language of its notices, and changing its email (ADR 155). */
export function AccountIdentity({ configured }: { configured: boolean }) {
  const T = words();
  const L = T.labels;
  const copy = COPY[lang()];
  const { me, auth, refresh, renewed } = useAccount();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [saving, runSave] = useBusy();
  const [changing, runChange] = useBusy();
  const select = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (me?.language && select.current && [...select.current.options].some(o => o.value === me.language))
      select.current.value = me.language;
  }, [me]);

  const saveLanguage = (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    void runSave(async () => {
      const language = select.current?.value;
      const made = await command('/accounts/me/language', { method: 'PUT', body: { language }, auth });
      if (made) {
        show('ok', T.saved);
        await refresh();
      }
    });
  };
  // The password, and with two-factor sign-in on a code, prove it is the person; the old address is told, the new one is to be
  // verified, and every other session is signed out.
  const changeEmail = (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    const form = e.currentTarget as HTMLFormElement;
    void runChange(async () => {
      const f = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
      const body = {
        email: f('email').value.trim(),
        password: f('password').value,
        ...(me?.twoFactor ? secondProof(f('code').value) : {}),
      };
      const made = await command('/accounts/me/email', { method: 'PUT', body, auth });
      if (!made) return;
      renewed(made);
      form.reset();
      show('ok', L.emailChanged);
      await refresh();
    });
  };

  return (
    <FoldCard fold="identity" titleId="id-title" title={copy.title} open>
      <dl class="kv">
        <dt>{copy.email}</dt>
        <dd id="me-email">{me ? me.email : '…'}</dd>
        <dt>{copy.roles}</dt>
        <dd id="me-roles">{me ? (me.roles || []).map(x => T.roleNames[x] || x).join(', ') : '…'}</dd>
      </dl>
      <form id="form-language" class="inline" onSubmit={saveLanguage}>
        <div class="field">
          <label for="language">{copy.language}</label>
          <select id="language" name="language" ref={select}>
            {LANGUAGES.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <Button class="pill-btn" type="submit" busy={saving} disabled={!configured}>
          {copy.save}
        </Button>
      </form>
      <details class="subfold" data-fold="email">
        <summary>
          <h3>{copy.change}</h3>
        </summary>
        <p class="lede">{copy.changeLede}</p>
        <form id="form-email" noValidate onSubmit={changeEmail}>
          <div class="field">
            <label for="email-new">{copy.newEmail}</label>
            <input id="email-new" name="email" type="email" autocomplete="email" required />
          </div>
          <div class="field">
            <label for="email-password">{copy.password}</label>
            <input id="email-password" name="password" type="password" autocomplete="current-password" required />
          </div>
          <div class="field" id="email-code-field" hidden={!me?.twoFactor}>
            <label for="email-code">{copy.code}</label>
            <input id="email-code" name="code" type="text" autocomplete="one-time-code" />
          </div>
          <Button class="pill-btn" type="submit" busy={changing} disabled={!configured}>
            {copy.change}
          </Button>
        </form>
      </details>
    </FoldCard>
  );
}
