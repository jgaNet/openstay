/**
 * The look of the authorization server's pages (ADR 137): the site's sign-in page's, so that signing an assistant in looks
 * like signing in. The rules are the site's own, copied from `site/home.css` (the tokens, the bar, the type) and
 * `site/account.css` (the card, the fields, the button, the alerts), and the colours are held to the site's by a test: the
 * pages are served by the API, on another origin, and must not break when the site changes or is down.
 */

/** The site's tokens, light and dark, as `site/home.css` declares them in `:root`. */
export const TOKENS = {
  light: {
    '--bg': '#f3efe6',
    '--surface': '#ffffff',
    '--ink': '#0b2433',
    '--muted': '#3d5562',
    '--line': '#e2dccf',
    '--teal': '#1b4a61',
    '--teal-ink': '#0b2433',
    '--teal-soft': '#ddebec',
    '--on-teal': '#ffffff',
  },
  dark: {
    '--bg': '#0b2433',
    '--surface': '#123447',
    '--ink': '#f3efe6',
    '--muted': '#a9bfc6',
    '--line': '#24495d',
    '--teal': '#9cc5cc',
    '--teal-ink': '#cfe3e8',
    '--teal-soft': '#173f52',
    '--on-teal': '#0b2433',
  },
} as const;

const declarations = (tokens: Record<string, string>) =>
  Object.entries(tokens)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');

export const STYLES = `
:root { ${declarations(TOKENS.light)} --shadow: 0 10px 30px rgba(23, 32, 31, 0.08);
  --display: 'Fraunces', 'Inter', ui-sans-serif, system-ui, sans-serif;
  --body: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
@media (prefers-color-scheme: dark) {
  :root { ${declarations(TOKENS.dark)} --shadow: 0 10px 30px rgba(0, 0, 0, 0.35); color-scheme: dark; }
  .alert.error { background: #3b1515; color: #fecaca; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.55 var(--body); -webkit-font-smoothing: antialiased; }
h1 { font-family: var(--display); letter-spacing: -0.02em; text-wrap: balance; margin: 0; }
button { font: inherit; }
.wrap { max-width: 1120px; margin: 0 auto; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.bar { background: var(--surface); border-bottom: 1px solid var(--line); }
.bar .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 64px; }
.brand { display: inline-flex; align-items: center; gap: 10px; font: 500 1.15rem var(--display); text-decoration: none; color: inherit; }
.brand svg { width: 30px; height: 30px; }
.brand { white-space: nowrap; }
.brand svg > rect { fill: none; }
.brand svg g path[stroke] { stroke: currentColor; }
.auth { min-height: calc(100vh - 64px); display: grid; place-items: start center; padding-block: 40px 60px; }
.auth-card { width: 100%; max-width: 440px; background: var(--surface); border: 1px solid var(--line); border-radius: 24px; padding: 28px 28px 24px; box-shadow: var(--shadow); }
.auth-card h1 { font-size: 1.6rem; margin-bottom: 6px; }
.auth-card .lede { color: var(--muted); margin: 0 0 20px; font-size: 0.98rem; }
.auth-card .lede strong { color: var(--ink); }
.field { display: grid; gap: 6px; margin-bottom: 14px; }
.field label { font-weight: 600; font-size: 0.92rem; }
.field input { width: 100%; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); color: var(--ink); font: 500 1rem var(--body); padding: 12px 14px; }
.field input:focus-visible { outline: 3px solid var(--teal-soft); border-color: var(--teal); }
.field .hint { color: var(--muted); font-size: 0.85rem; }
.pw { position: relative; }
.pw input { padding-right: 84px; }
.pw button { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); border: 0; background: transparent; color: var(--teal-ink); font-weight: 600; font-size: 0.85rem; cursor: pointer; padding: 6px 8px; border-radius: 8px; }
.submit { width: 100%; border: 0; background: var(--teal); color: var(--on-teal); border-radius: 999px; padding: 13px 20px; font: 700 1rem var(--body); cursor: pointer; margin-top: 6px; }
.submit:hover { filter: brightness(1.07); }
.secondary { width: 100%; border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 12px 20px; font: 600 0.95rem var(--body); cursor: pointer; margin-top: 10px; }
.alert { border-radius: 12px; padding: 12px 14px; font-size: 0.93rem; margin-bottom: 14px; line-height: 1.45; }
.alert.error { background: #fde8e8; color: #7f1d1d; }
.alert.ok { background: var(--teal-soft); color: var(--teal-ink); }
.switch { text-align: center; color: var(--muted); font-size: 0.93rem; margin: 18px 0 0; }
.switch a, .switch button { color: var(--teal-ink); font-weight: 600; }
.switch button { border: 0; background: none; padding: 0; cursor: pointer; text-decoration: underline; }
.scopes { list-style: none; margin: 0 0 16px; padding: 0; display: grid; gap: 8px; }
.scopes li { display: flex; gap: 10px; align-items: start; border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; background: var(--bg); }
.scopes li::before { content: '✓'; color: var(--teal); font-weight: 700; }
.fine { color: var(--muted); font-size: 0.85rem; margin: 0 0 16px; }
@media (max-width: 480px) { .auth-card { padding: 22px 18px; border-radius: 18px; } }
`;

/** The site's mark, as its bar draws it. */
export const BRAND_MARK =
  '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#0b2433"/><g transform="translate(6.65 5) scale(.55)"><path d="M3 38V17a14 14 0 0 1 28 0v21" fill="none" stroke="#f3efe6" stroke-width="4.4"/><path d="M10 31a7 7 0 0 1 14 0z" fill="#f5b800"/><path d="M0 31h7M27 31h7M7 35.5h20" stroke="#f3efe6" stroke-width="3.2"/></g></svg>';
