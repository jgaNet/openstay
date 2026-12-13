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
.brand svg { width: auto; height: 30px; }
.brand { white-space: nowrap; }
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

/** The site's lockup, as its bar draws it: the arch, the name outlined, the quay under it (the brand's charter). */
export const BRAND_MARK =
  '<svg viewBox="0 0 108.46 40" aria-hidden="true"><path d="M3 38V17a14 14 0 0 1 28 0v21" fill="none" stroke="currentColor" stroke-width="3.2"/><path d="M10 31a7 7 0 0 1 14 0z" fill="#f5b800"/><path d="M0 31h7M7 35.5h20M27 31H107.86" stroke="currentColor" stroke-width="2.4"/><path d="M45.1 28.2Q44.8 28.2 44.8 28.0L44.8 28.0L44.4 25.9Q44.4 25.8 44.3 25.8L44.3 25.8L41.6 25.8Q41.5 25.8 41.5 25.9L41.5 25.9L41.1 28.0Q41.1 28.2 40.8 28.2L40.8 28.2L38.3 28.2Q38.0 28.2 38.1 27.9L38.1 27.9L41.3 13.4Q41.3 13.2 41.5 13.2L41.5 13.2L44.4 13.2Q44.7 13.2 44.7 13.4L44.7 13.4L47.8 27.9L47.9 28.0Q47.9 28.2 47.6 28.2L47.6 28.2L45.1 28.2ZM41.9 23.4Q41.9 23.5 42.0 23.5L42.0 23.5L43.9 23.5Q44.0 23.5 44.0 23.4L44.0 23.4L43.0 17.5Q43.0 17.4 42.9 17.4Q42.9 17.4 42.8 17.5L42.8 17.5L41.9 23.4ZM51.5 28.2Q51.4 28.2 51.3 28.1Q51.2 28.1 51.2 27.9L51.2 27.9L51.2 13.5Q51.2 13.3 51.3 13.3Q51.4 13.2 51.5 13.2L51.5 13.2L54.0 13.2Q54.1 13.2 54.2 13.3Q54.2 13.3 54.2 13.5L54.2 13.5L54.2 18.9Q54.2 18.9 54.3 19.0Q54.4 19.0 54.4 18.9L54.4 18.9L57.1 13.4Q57.2 13.2 57.4 13.2L57.4 13.2L60.1 13.2Q60.2 13.2 60.3 13.3Q60.4 13.3 60.3 13.5L60.3 13.5L57.1 19.7Q57.1 19.8 57.1 19.8L57.1 19.8L60.5 27.9Q60.5 27.9 60.5 28.0L60.5 28.0Q60.5 28.2 60.3 28.2L60.3 28.2L57.6 28.2Q57.4 28.2 57.3 28.0L57.3 28.0L55.1 22.4Q55.0 22.3 55.0 22.3Q55.0 22.3 54.9 22.4L54.9 22.4L54.3 23.5Q54.2 23.6 54.2 23.6L54.2 23.6L54.2 27.9Q54.2 28.1 54.2 28.1Q54.1 28.2 54.0 28.2L54.0 28.2L51.5 28.2ZM68.0 28.4Q66.0 28.4 64.9 27.2Q63.7 26.1 63.7 24.1L63.7 24.1L63.7 17.3Q63.7 15.3 64.9 14.2Q66.0 13.0 68.0 13.0L68.0 13.0Q70.0 13.0 71.2 14.2Q72.4 15.3 72.4 17.3L72.4 17.3L72.4 24.1Q72.4 26.1 71.2 27.2Q70.0 28.4 68.0 28.4L68.0 28.4ZM68.0 25.8Q68.6 25.8 69.0 25.4Q69.3 24.9 69.3 24.3L69.3 24.3L69.3 17.1Q69.3 16.5 69.0 16.0Q68.6 15.6 68.0 15.6L68.0 15.6Q67.4 15.6 67.1 16.0Q66.7 16.5 66.7 17.1L66.7 17.1L66.7 24.3Q66.7 24.9 67.1 25.4Q67.4 25.8 68.0 25.8L68.0 25.8ZM80.0 28.4Q78.8 28.4 77.8 27.9Q76.9 27.4 76.4 26.5Q75.9 25.6 75.9 24.4L75.9 24.4L75.9 23.8Q75.9 23.7 75.9 23.6Q76.0 23.6 76.1 23.6L76.1 23.6L78.6 23.6Q78.7 23.6 78.8 23.6Q78.8 23.7 78.8 23.8L78.8 23.8L78.8 24.3Q78.8 25.0 79.2 25.4Q79.5 25.8 80.0 25.8L80.0 25.8Q80.6 25.8 80.9 25.4Q81.2 25.0 81.2 24.4L81.2 24.4Q81.2 23.7 80.8 23.3Q80.4 22.8 79.1 21.9L79.1 21.9Q78.1 21.1 77.4 20.5Q76.7 19.9 76.3 19.1Q75.8 18.2 75.8 17.0L75.8 17.0Q75.8 15.2 76.9 14.1Q78.1 13.0 79.9 13.0L79.9 13.0Q81.8 13.0 83.0 14.2Q84.1 15.3 84.1 17.1L84.1 17.1L84.1 17.7Q84.1 17.8 84.0 17.8Q84.0 17.9 83.9 17.9L83.9 17.9L81.4 17.9Q81.3 17.9 81.2 17.8Q81.1 17.8 81.1 17.7L81.1 17.7L81.1 17.1Q81.1 16.4 80.8 16.0Q80.5 15.6 79.9 15.6L79.9 15.6Q79.4 15.6 79.1 16.0Q78.8 16.4 78.8 17.0L78.8 17.0Q78.8 17.7 79.2 18.2Q79.6 18.7 80.8 19.5L80.8 19.5Q82.1 20.5 82.8 21.1Q83.5 21.8 83.9 22.5Q84.2 23.2 84.2 24.3L84.2 24.3Q84.2 26.1 83.1 27.3Q81.9 28.4 80.0 28.4L80.0 28.4ZM96.1 13.2Q96.2 13.2 96.3 13.3Q96.4 13.3 96.4 13.5L96.4 13.5L96.4 15.5Q96.4 15.6 96.3 15.7Q96.2 15.8 96.1 15.8L96.1 15.8L93.5 15.8Q93.4 15.8 93.4 15.9L93.4 15.9L93.4 27.9Q93.4 28.1 93.3 28.1Q93.2 28.2 93.1 28.2L93.1 28.2L90.6 28.2Q90.5 28.2 90.4 28.1Q90.3 28.1 90.3 27.9L90.3 27.9L90.3 15.9Q90.3 15.8 90.2 15.8L90.2 15.8L87.7 15.8Q87.5 15.8 87.5 15.7Q87.4 15.6 87.4 15.5L87.4 15.5L87.4 13.5Q87.4 13.3 87.5 13.3Q87.5 13.2 87.7 13.2L87.7 13.2L96.1 13.2ZM107.9 15.5Q107.9 15.6 107.8 15.7Q107.7 15.8 107.6 15.8L107.6 15.8L103.1 15.8Q103.0 15.8 103.0 15.9L103.0 15.9L103.0 19.3Q103.0 19.4 103.1 19.4L103.1 19.4L105.7 19.4Q105.8 19.4 105.9 19.5Q106.0 19.5 106.0 19.6L106.0 19.6L106.0 21.7Q106.0 21.8 105.9 21.9Q105.8 22.0 105.7 22.0L105.7 22.0L103.1 22.0Q103.0 22.0 103.0 22.1L103.0 22.1L103.0 25.5Q103.0 25.6 103.1 25.6L103.1 25.6L107.6 25.6Q107.7 25.6 107.8 25.7Q107.9 25.8 107.9 25.9L107.9 25.9L107.9 27.9Q107.9 28.1 107.8 28.1Q107.7 28.2 107.6 28.2L107.6 28.2L100.3 28.2Q100.1 28.2 100.1 28.1Q100.0 28.1 100.0 27.9L100.0 27.9L100.0 13.5Q100.0 13.3 100.1 13.3Q100.1 13.2 100.3 13.2L100.3 13.2L107.6 13.2Q107.7 13.2 107.8 13.3Q107.9 13.3 107.9 13.5L107.9 13.5L107.9 15.5Z" fill="currentColor"/></svg>';
