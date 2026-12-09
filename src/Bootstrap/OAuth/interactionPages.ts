/**
 * The pages of OpenStay's authorization server (ADR 136): signing in with the account's password and, when the account has it on,
 * its second factor; then consenting to what an assistant asks. Served by the API, on the issuer's origin, as plain HTML forms
 * that work without JavaScript; each form carries the interaction's CSRF token. In French or in English, as the browser asks.
 */

export type Language = 'fr' | 'en';

export const languageOf = (acceptLanguage: string | undefined): Language =>
  /^\s*fr\b/i.test(acceptLanguage ?? '') ? 'fr' : 'en';

const escape = (text: string): string =>
  text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const TEXTS = {
  fr: {
    signInTitle: 'Connecter un assistant à OpenStay',
    signInLead: (client: string) =>
      `<strong>${client}</strong> demande à agir pour votre compte OpenStay. Connectez-vous pour continuer.`,
    email: 'E-mail',
    password: 'Mot de passe',
    code: 'Code de vérification',
    codeHint: "Le code à six chiffres de votre application d'authentification, ou un code de récupération.",
    signIn: 'Se connecter',
    cancel: 'Annuler',
    refused: 'E-mail ou mot de passe incorrect.',
    needCode: "Entrez le code de votre application d'authentification, ou un code de récupération.",
    wrongCode: 'Ce code est incorrect ou déjà utilisé.',
    consentTitle: 'Autoriser cet assistant ?',
    consentLead: (client: string) => `<strong>${client}</strong> pourra, pour votre compte :`,
    consentNote:
      'Les opérations qui vous engagent (réserver, payer, publier, annuler) vous demandent toujours votre accord sur OpenStay. Vous pouvez retirer cet accès à tout moment depuis votre compte.',
    allow: 'Autoriser',
    deny: 'Refuser',
    revoked: 'Vous avez retiré cet accès à cet assistant : il ne peut plus agir pour votre compte.',
    expired: 'Cette demande a expiré. Recommencez depuis votre assistant.',
  },
  en: {
    signInTitle: 'Connect an assistant to OpenStay',
    signInLead: (client: string) =>
      `<strong>${client}</strong> asks to act for your OpenStay account. Sign in to continue.`,
    email: 'Email',
    password: 'Password',
    code: 'Verification code',
    codeHint: 'The six-digit code from your authenticator app, or a recovery code.',
    signIn: 'Sign in',
    cancel: 'Cancel',
    refused: 'The email or the password is wrong.',
    needCode: 'Enter the code from your authenticator app, or a recovery code.',
    wrongCode: 'This code is wrong or already used.',
    consentTitle: 'Allow this assistant?',
    consentLead: (client: string) => `<strong>${client}</strong> will be able, for your account, to:`,
    consentNote:
      'Operations that commit you (booking, paying, publishing, cancelling) still ask for your approval on OpenStay. You can remove this access at any time from your account.',
    allow: 'Allow',
    deny: 'Deny',
    revoked: 'You removed this assistant’s access: it can no longer act for your account.',
    expired: 'This request has expired. Start again from your assistant.',
  },
} as const;

/** What each delegation scope lets an assistant do, as the consent names it (ADR 104's scopes). */
const SCOPES: Record<Language, Record<string, string>> = {
  fr: {
    'accommodation:read': 'lire vos annonces et vos établissements',
    'accommodation:write': 'créer et modifier vos annonces',
    'booking:read': 'lire vos réservations et vos devis',
    'booking:write': 'demander, modifier ou annuler des réservations',
    'payment:read': 'lire vos paiements et vos versements',
    'payment:write': 'préparer des paiements',
    'message:read': 'lire vos messages',
    'message:write': 'écrire des messages',
    'profile:read': 'lire votre profil',
    'profile:write': 'vous demander votre accord sur OpenStay',
    'moderation:read': 'lire ce qui attend une modération',
    'moderation:write': 'préparer des décisions de modération',
  },
  en: {
    'accommodation:read': 'read your listings and establishments',
    'accommodation:write': 'create and change your listings',
    'booking:read': 'read your bookings and quotes',
    'booking:write': 'request, change or cancel bookings',
    'payment:read': 'read your payments and payouts',
    'payment:write': 'prepare payments',
    'message:read': 'read your messages',
    'message:write': 'write messages',
    'profile:read': 'read your profile',
    'profile:write': 'ask for your approval on OpenStay',
    'moderation:read': 'read what waits for moderation',
    'moderation:write': 'prepare moderation decisions',
  },
};

function page(language: Language, title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escape(title)} · OpenStay</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; background: #f6f4ef; color: #1d1b17; margin: 0; }
  main { max-width: 26rem; margin: 3rem auto; background: #fff; padding: 2rem; border-radius: 12px; box-shadow: 0 1px 4px #0002; }
  h1 { font-size: 1.3rem; margin-top: 0; } label { display: block; margin-top: 1rem; font-weight: 600; }
  input { width: 100%; box-sizing: border-box; padding: .6rem; font: inherit; border: 1px solid #bbb; border-radius: 8px; }
  .hint { color: #666; font-size: .85rem; } .error { color: #a3221c; } ul { padding-left: 1.2rem; }
  .actions { display: flex; gap: .75rem; margin-top: 1.5rem; }
  button { font: inherit; padding: .6rem 1.2rem; border-radius: 8px; border: 1px solid #1d1b17; background: #fff; cursor: pointer; }
  button.primary { background: #1d1b17; color: #fff; }
</style>
</head>
<body><main>
<h1>${escape(title)}</h1>
${body}
</main></body>
</html>`;
}

export interface SignInPage {
  language: Language;
  action: string;
  abort: string;
  csrf: string;
  client: string;
  email?: string;
  /** Whether the second factor is asked: the password was right and the account has it on. */
  askCode?: boolean;
  error?: 'refused' | 'needCode' | 'wrongCode';
}

export function signInPage({ language, action, abort, csrf, client, email, askCode, error }: SignInPage): string {
  const t = TEXTS[language];
  const message = error ? `<p class="error" role="alert">${escape(t[error])}</p>` : '';
  const code = askCode
    ? `<label for="code">${t.code}</label>
<input id="code" name="code" autocomplete="one-time-code" inputmode="numeric" required autofocus>
<p class="hint">${t.codeHint}</p>`
    : '';
  return page(
    language,
    t.signInTitle,
    `<p>${t.signInLead(escape(client))}</p>
${message}
<form method="post" action="${escape(action)}">
<input type="hidden" name="csrf" value="${escape(csrf)}">
<label for="email">${t.email}</label>
<input id="email" name="email" type="email" autocomplete="username" value="${escape(email ?? '')}" required ${askCode ? '' : 'autofocus'}>
<label for="password">${t.password}</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
${code}
<div class="actions"><button class="primary" type="submit">${t.signIn}</button></div>
</form>
<form method="post" action="${escape(abort)}"><input type="hidden" name="csrf" value="${escape(csrf)}"><div class="actions"><button type="submit">${t.cancel}</button></div></form>`,
  );
}

export interface ConsentPage {
  language: Language;
  action: string;
  abort: string;
  csrf: string;
  client: string;
  scopes: string[];
}

export function consentPage({ language, action, abort, csrf, client, scopes }: ConsentPage): string {
  const t = TEXTS[language];
  const items = scopes.map(scope => `<li>${escape(SCOPES[language][scope] ?? scope)}</li>`).join('');
  return page(
    language,
    t.consentTitle,
    `<p>${t.consentLead(escape(client))}</p>
<ul>${items}</ul>
<p class="hint">${t.consentNote}</p>
<div class="actions">
<form method="post" action="${escape(action)}"><input type="hidden" name="csrf" value="${escape(csrf)}"><button class="primary" type="submit">${t.allow}</button></form>
<form method="post" action="${escape(abort)}"><input type="hidden" name="csrf" value="${escape(csrf)}"><button type="submit">${t.deny}</button></form>
</div>`,
  );
}

export function messagePage(language: Language, kind: 'revoked' | 'expired'): string {
  const t = TEXTS[language];
  return page(language, t.signInTitle, `<p>${escape(t[kind])}</p>`);
}
