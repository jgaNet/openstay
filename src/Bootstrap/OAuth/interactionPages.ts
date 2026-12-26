import { BRAND_MARK, STYLES } from '@Bootstrap/OAuth/interactionStyles';

/**
 * The pages of Akoste's authorization server (ADR 137), in the site's look (`interactionStyles`): signing in with the
 * account's email and password, then, when the account has it on, its second factor alone, on a page of its own; then
 * consenting to what an assistant asks. Served by the API, on the issuer's origin, as plain HTML forms that work without
 * JavaScript; each form carries the interaction's CSRF token. In French or in English, as the browser asks.
 */

export type Language = 'fr' | 'en';

export const languageOf = (acceptLanguage: string | undefined): Language =>
  /^\s*fr\b/i.test(acceptLanguage ?? '') ? 'fr' : 'en';

const escape = (text: string): string =>
  text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const TEXTS = {
  fr: {
    signInTitle: 'Se connecter',
    signInLead: (client: string) =>
      `<strong>${client}</strong> demande à agir pour votre compte Akoste. Connectez-vous avec l'e-mail et le mot de passe de votre compte.`,
    email: 'E-mail',
    password: 'Mot de passe',
    code: 'Code de vérification',
    codeHint: "Le code à six chiffres de votre application d'authentification, ou un code de récupération.",
    signIn: 'Se connecter',
    cancel: 'Annuler',
    show: 'Afficher',
    hide: 'Masquer',
    forgot: 'Mot de passe oublié ?',
    codeTitle: 'Vérification en deux étapes',
    codeLead: (email: string) =>
      `Connecté en tant que <strong>${email}</strong>. Entrez le code de votre application d'authentification.`,
    verify: 'Vérifier',
    otherAccount: 'Utiliser un autre compte',
    codeExpired: 'La vérification a expiré. Reconnectez-vous avec votre e-mail et votre mot de passe.',
    refused: 'E-mail ou mot de passe incorrect.',
    wrongCode: 'Ce code est incorrect ou déjà utilisé.',
    consentTitle: 'Autoriser cet assistant ?',
    consentLead: (client: string) => `<strong>${client}</strong> pourra, pour votre compte :`,
    consentOrigin: (host: string) => `Il renverra vers <strong>${host}</strong>.`,
    consentUnverified:
      'Akoste n’a pas vérifié cet assistant : son nom est celui qu’il se donne. Ne l’autorisez que si vous reconnaissez cette adresse.',
    consentNote:
      'Les opérations qui vous engagent (réserver, payer, publier, annuler) vous demandent toujours votre accord sur Akoste. Vous pouvez retirer cet accès à tout moment depuis votre compte.',
    allow: 'Autoriser',
    deny: 'Refuser',
    revoked: 'Vous avez retiré cet accès à cet assistant : il ne peut plus agir pour votre compte.',
    expired: 'Cette demande a expiré. Recommencez depuis votre assistant.',
  },
  en: {
    signInTitle: 'Sign in',
    signInLead: (client: string) =>
      `<strong>${client}</strong> asks to act for your Akoste account. Sign in with the email and password of your account.`,
    email: 'Email',
    password: 'Password',
    code: 'Verification code',
    codeHint: 'The six-digit code from your authenticator app, or a recovery code.',
    signIn: 'Sign in',
    cancel: 'Cancel',
    show: 'Show',
    hide: 'Hide',
    forgot: 'Forgot your password?',
    codeTitle: 'Two-step verification',
    codeLead: (email: string) => `Signed in as <strong>${email}</strong>. Enter the code from your authenticator app.`,
    verify: 'Verify',
    otherAccount: 'Use another account',
    codeExpired: 'The verification has expired. Sign in again with your email and password.',
    refused: 'The email or the password is wrong.',
    wrongCode: 'This code is wrong or already used.',
    consentTitle: 'Allow this assistant?',
    consentLead: (client: string) => `<strong>${client}</strong> will be able, for your account, to:`,
    consentOrigin: (host: string) => `It will send you back to <strong>${host}</strong>.`,
    consentUnverified:
      'Akoste has not verified this assistant: its name is the one it gives itself. Only allow it if you recognise this address.',
    consentNote:
      'Operations that commit you (booking, paying, publishing, cancelling) still ask for your approval on Akoste. You can remove this access at any time from your account.',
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
    'profile:write': 'vous demander votre accord sur Akoste',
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
    'profile:write': 'ask for your approval on Akoste',
    'moderation:read': 'read what waits for moderation',
    'moderation:write': 'prepare moderation decisions',
  },
};

/** Where the site is: its mark links home, and a forgotten password is reset there. */
export interface Site {
  /** The site's origin, `https://akoste.exostic.com`; none, the mark links nowhere and no reset is offered. */
  site?: string;
}

const siteUrl = (site: string | undefined, language: Language, path: string) =>
  site ? `${site.replace(/\/$/, '')}/${language === 'en' ? 'en/' : ''}${path}` : undefined;

function page(language: Language, title: string, body: string, site?: string): string {
  const t = TEXTS[language];
  const home = siteUrl(site, language, '');
  // The site's own typefaces, as every page of the site has them (web/static/fonts): no request to another host than the site's. With
  // no site configured, the page keeps the fallbacks its styles name.
  const fonts = site ? `${site.replace(/\/$/, '')}/fonts/fonts.css` : undefined;
  const brand = BRAND_MARK;
  return `<!DOCTYPE html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#1b4a61">
<title>${escape(title)} · Akoste</title>
${fonts ? `<link rel="stylesheet" href="${escape(fonts)}">\n` : ''}<style>${STYLES}</style>
</head>
<body>
<header class="bar"><div class="wrap">${home ? `<a class="brand" href="${escape(home)}" aria-label="Akoste">${brand}</a>` : `<span class="brand" role="img" aria-label="Akoste">${brand}</span>`}</div></header>
<main class="wrap auth">
<section class="auth-card" aria-labelledby="title">
<h1 id="title">${escape(title)}</h1>
${body}
</section>
</main>
<script>
document.querySelectorAll('.pw button').forEach(function (b) {
  b.hidden = false;
  b.addEventListener('click', function () {
    var input = b.parentElement.querySelector('input');
    var shown = input.type === 'text';
    input.type = shown ? 'password' : 'text';
    b.textContent = shown ? ${JSON.stringify(t.show)} : ${JSON.stringify(t.hide)};
  });
});
</script>
</body>
</html>`;
}

const alert = (kind: 'error' | 'ok', text: string) =>
  `<div class="alert ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${escape(text)}</div>`;

const cancelForm = (abort: string, csrf: string, label: string) =>
  `<form class="switch" method="post" action="${escape(abort)}"><input type="hidden" name="csrf" value="${escape(csrf)}"><button type="submit">${escape(label)}</button></form>`;

export interface SignInPage extends Site {
  language: Language;
  action: string;
  abort: string;
  csrf: string;
  client: string;
  email?: string;
  error?: 'refused' | 'codeExpired';
}

/** The first step: the account's email and password, as the site's sign-in asks them. */
export function signInPage({ language, action, abort, csrf, client, email, error, site }: SignInPage): string {
  const t = TEXTS[language];
  const forgot = siteUrl(site, language, 'reset/');
  return page(
    language,
    t.signInTitle,
    `<p class="lede">${t.signInLead(escape(client))}</p>
${error ? alert('error', t[error]) : ''}
<form method="post" action="${escape(action)}">
<input type="hidden" name="csrf" value="${escape(csrf)}">
<div class="field">
<label for="email">${t.email}</label>
<input id="email" name="email" type="email" autocomplete="username" inputmode="email" value="${escape(email ?? '')}" required${email ? '' : ' autofocus'}>
</div>
<div class="field">
<label for="password">${t.password}</label>
<div class="pw"><input id="password" name="password" type="password" autocomplete="current-password" required${email ? ' autofocus' : ''}><button type="button" hidden>${t.show}</button></div>
</div>
<button class="submit" type="submit">${t.signIn}</button>
</form>
${forgot ? `<p class="switch"><a href="${escape(forgot)}" target="_blank" rel="noopener">${t.forgot}</a></p>` : ''}
${cancelForm(abort, csrf, t.cancel)}`,
    site,
  );
}

export interface CodePage extends Site {
  language: Language;
  action: string;
  abort: string;
  csrf: string;
  /** The page of the first step, to sign in with another account. */
  restart: string;
  email: string;
  error?: 'wrongCode';
}

/** The second step, once the password was right: the code alone, for the account the first step named. */
export function codePage({ language, action, abort, csrf, restart, email, error, site }: CodePage): string {
  const t = TEXTS[language];
  return page(
    language,
    t.codeTitle,
    `<p class="lede">${t.codeLead(escape(email))}</p>
${error ? alert('error', t[error]) : ''}
<form method="post" action="${escape(action)}">
<input type="hidden" name="csrf" value="${escape(csrf)}">
<div class="field">
<label for="code">${t.code}</label>
<input id="code" name="code" type="text" autocomplete="one-time-code" inputmode="numeric" required autofocus>
<span class="hint">${t.codeHint}</span>
</div>
<button class="submit" type="submit">${t.verify}</button>
</form>
<p class="switch"><a href="${escape(restart)}">${t.otherAccount}</a></p>
${cancelForm(abort, csrf, t.cancel)}`,
    site,
  );
}

export interface ConsentPage extends Site {
  language: Language;
  action: string;
  abort: string;
  csrf: string;
  client: string;
  /** The host the assistant answers from: its metadata document's, or the one its redirect goes to. */
  origin: string;
  /** Whether that host vouches for the name (a metadata document), or the name is only what the client registered. */
  verified: boolean;
  scopes: string[];
}

export function consentPage({
  language,
  action,
  abort,
  csrf,
  client,
  origin,
  verified,
  scopes,
  site,
}: ConsentPage): string {
  const t = TEXTS[language];
  const items = scopes.map(scope => `<li>${escape(SCOPES[language][scope] ?? scope)}</li>`).join('');
  return page(
    language,
    t.consentTitle,
    `<p class="lede">${t.consentLead(escape(client))}</p>
${origin ? `<p class="fine">${t.consentOrigin(escape(origin))}</p>` : ''}
${verified ? '' : `<p class="fine">${t.consentUnverified}</p>`}
<ul class="scopes">${items}</ul>
<p class="fine">${t.consentNote}</p>
<form method="post" action="${escape(action)}"><input type="hidden" name="csrf" value="${escape(csrf)}"><button class="submit" type="submit">${t.allow}</button></form>
<form method="post" action="${escape(abort)}"><input type="hidden" name="csrf" value="${escape(csrf)}"><button class="secondary" type="submit">${t.deny}</button></form>`,
    site,
  );
}

export function messagePage(language: Language, kind: 'revoked' | 'expired', site?: string): string {
  const t = TEXTS[language];
  return page(language, t.signInTitle, `<p class="lede">${escape(t[kind])}</p>`, site);
}
