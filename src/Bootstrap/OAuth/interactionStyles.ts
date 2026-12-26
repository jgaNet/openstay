/**
 * The look of the authorization server's pages (ADR 137): the site's sign-in page's, so that signing an assistant in looks
 * like signing in. The rules are the site's own, copied from `web/static/home.css` (the tokens, the bar, the type) and
 * `web/static/account.css` (the card, the fields, the button, the alerts), and the colours are held to the site's by a test: the
 * pages are served by the API, on another origin, and must not break when the site changes or is down.
 */

/** The site's tokens, light and dark, as `web/static/home.css` declares them in `:root`. */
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
.brand svg { width: auto; height: 44px; }
@media (max-width: 640px) { .brand svg { height: 36px; } }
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

/** The site's lockup, as its bar draws it: the arch, the name outlined, the quay under it and "BY EXOSTIC" (the brand's charter). */
export const BRAND_MARK =
  '<svg data-brand="lockup" viewBox="0 0 108.46 40" aria-hidden="true"><path d="M3 38V17a14 14 0 0 1 28 0v21" fill="none" stroke="currentColor" stroke-width="3.2"/><path d="M10 31a7 7 0 0 1 14 0z" fill="#f5b800"/><path d="M0 31h7M27 31h7M7 35.5h20" stroke="currentColor" stroke-width="2.4"/><path d="M27 31H107.86" stroke="currentColor" stroke-width="2.4"/><path d="M45.1 28.2Q44.8 28.2 44.8 28.0L44.8 28.0L44.4 25.9Q44.4 25.8 44.3 25.8L44.3 25.8L41.6 25.8Q41.5 25.8 41.5 25.9L41.5 25.9L41.1 28.0Q41.1 28.2 40.8 28.2L40.8 28.2L38.3 28.2Q38.0 28.2 38.1 27.9L38.1 27.9L41.3 13.4Q41.3 13.2 41.5 13.2L41.5 13.2L44.4 13.2Q44.7 13.2 44.7 13.4L44.7 13.4L47.8 27.9L47.9 28.0Q47.9 28.2 47.6 28.2L47.6 28.2L45.1 28.2ZM41.9 23.4Q41.9 23.5 42.0 23.5L42.0 23.5L43.9 23.5Q44.0 23.5 44.0 23.4L44.0 23.4L43.0 17.5Q43.0 17.4 42.9 17.4Q42.9 17.4 42.8 17.5L42.8 17.5L41.9 23.4ZM51.5 28.2Q51.4 28.2 51.3 28.1Q51.2 28.1 51.2 27.9L51.2 27.9L51.2 13.5Q51.2 13.3 51.3 13.3Q51.4 13.2 51.5 13.2L51.5 13.2L54.0 13.2Q54.1 13.2 54.2 13.3Q54.2 13.3 54.2 13.5L54.2 13.5L54.2 18.9Q54.2 18.9 54.3 19.0Q54.4 19.0 54.4 18.9L54.4 18.9L57.1 13.4Q57.2 13.2 57.4 13.2L57.4 13.2L60.1 13.2Q60.2 13.2 60.3 13.3Q60.4 13.3 60.3 13.5L60.3 13.5L57.1 19.7Q57.1 19.8 57.1 19.8L57.1 19.8L60.5 27.9Q60.5 27.9 60.5 28.0L60.5 28.0Q60.5 28.2 60.3 28.2L60.3 28.2L57.6 28.2Q57.4 28.2 57.3 28.0L57.3 28.0L55.1 22.4Q55.0 22.3 55.0 22.3Q55.0 22.3 54.9 22.4L54.9 22.4L54.3 23.5Q54.2 23.6 54.2 23.6L54.2 23.6L54.2 27.9Q54.2 28.1 54.2 28.1Q54.1 28.2 54.0 28.2L54.0 28.2L51.5 28.2ZM68.0 28.4Q66.0 28.4 64.9 27.2Q63.7 26.1 63.7 24.1L63.7 24.1L63.7 17.3Q63.7 15.3 64.9 14.2Q66.0 13.0 68.0 13.0L68.0 13.0Q70.0 13.0 71.2 14.2Q72.4 15.3 72.4 17.3L72.4 17.3L72.4 24.1Q72.4 26.1 71.2 27.2Q70.0 28.4 68.0 28.4L68.0 28.4ZM68.0 25.8Q68.6 25.8 69.0 25.4Q69.3 24.9 69.3 24.3L69.3 24.3L69.3 17.1Q69.3 16.5 69.0 16.0Q68.6 15.6 68.0 15.6L68.0 15.6Q67.4 15.6 67.1 16.0Q66.7 16.5 66.7 17.1L66.7 17.1L66.7 24.3Q66.7 24.9 67.1 25.4Q67.4 25.8 68.0 25.8L68.0 25.8ZM80.0 28.4Q78.8 28.4 77.8 27.9Q76.9 27.4 76.4 26.5Q75.9 25.6 75.9 24.4L75.9 24.4L75.9 23.8Q75.9 23.7 75.9 23.6Q76.0 23.6 76.1 23.6L76.1 23.6L78.6 23.6Q78.7 23.6 78.8 23.6Q78.8 23.7 78.8 23.8L78.8 23.8L78.8 24.3Q78.8 25.0 79.2 25.4Q79.5 25.8 80.0 25.8L80.0 25.8Q80.6 25.8 80.9 25.4Q81.2 25.0 81.2 24.4L81.2 24.4Q81.2 23.7 80.8 23.3Q80.4 22.8 79.1 21.9L79.1 21.9Q78.1 21.1 77.4 20.5Q76.7 19.9 76.3 19.1Q75.8 18.2 75.8 17.0L75.8 17.0Q75.8 15.2 76.9 14.1Q78.1 13.0 79.9 13.0L79.9 13.0Q81.8 13.0 83.0 14.2Q84.1 15.3 84.1 17.1L84.1 17.1L84.1 17.7Q84.1 17.8 84.0 17.8Q84.0 17.9 83.9 17.9L83.9 17.9L81.4 17.9Q81.3 17.9 81.2 17.8Q81.1 17.8 81.1 17.7L81.1 17.7L81.1 17.1Q81.1 16.4 80.8 16.0Q80.5 15.6 79.9 15.6L79.9 15.6Q79.4 15.6 79.1 16.0Q78.8 16.4 78.8 17.0L78.8 17.0Q78.8 17.7 79.2 18.2Q79.6 18.7 80.8 19.5L80.8 19.5Q82.1 20.5 82.8 21.1Q83.5 21.8 83.9 22.5Q84.2 23.2 84.2 24.3L84.2 24.3Q84.2 26.1 83.1 27.3Q81.9 28.4 80.0 28.4L80.0 28.4ZM96.1 13.2Q96.2 13.2 96.3 13.3Q96.4 13.3 96.4 13.5L96.4 13.5L96.4 15.5Q96.4 15.6 96.3 15.7Q96.2 15.8 96.1 15.8L96.1 15.8L93.5 15.8Q93.4 15.8 93.4 15.9L93.4 15.9L93.4 27.9Q93.4 28.1 93.3 28.1Q93.2 28.2 93.1 28.2L93.1 28.2L90.6 28.2Q90.5 28.2 90.4 28.1Q90.3 28.1 90.3 27.9L90.3 27.9L90.3 15.9Q90.3 15.8 90.2 15.8L90.2 15.8L87.7 15.8Q87.5 15.8 87.5 15.7Q87.4 15.6 87.4 15.5L87.4 15.5L87.4 13.5Q87.4 13.3 87.5 13.3Q87.5 13.2 87.7 13.2L87.7 13.2L96.1 13.2ZM107.9 15.5Q107.9 15.6 107.8 15.7Q107.7 15.8 107.6 15.8L107.6 15.8L103.1 15.8Q103.0 15.8 103.0 15.9L103.0 15.9L103.0 19.3Q103.0 19.4 103.1 19.4L103.1 19.4L105.7 19.4Q105.8 19.4 105.9 19.5Q106.0 19.5 106.0 19.6L106.0 19.6L106.0 21.7Q106.0 21.8 105.9 21.9Q105.8 22.0 105.7 22.0L105.7 22.0L103.1 22.0Q103.0 22.0 103.0 22.1L103.0 22.1L103.0 25.5Q103.0 25.6 103.1 25.6L103.1 25.6L107.6 25.6Q107.7 25.6 107.8 25.7Q107.9 25.8 107.9 25.9L107.9 25.9L107.9 27.9Q107.9 28.1 107.8 28.1Q107.7 28.2 107.6 28.2L107.6 28.2L100.3 28.2Q100.1 28.2 100.1 28.1Q100.0 28.1 100.0 27.9L100.0 27.9L100.0 13.5Q100.0 13.3 100.1 13.3Q100.1 13.2 100.3 13.2L100.3 13.2L107.6 13.2Q107.7 13.2 107.8 13.3Q107.9 13.3 107.9 13.5L107.9 13.5L107.9 15.5Z" fill="currentColor"/><path d="M72.9 36.8Q72.9 37.4 72.6 37.7Q72.3 38 71.7 38L71.7 38L70.6 38Q70.6 38 70.6 38.0Q70.6 38.0 70.6 37.9L70.6 37.9L70.6 33.7Q70.6 33.6 70.6 33.6Q70.6 33.6 70.6 33.6L70.6 33.6L71.6 33.6Q72.2 33.6 72.6 33.9Q72.9 34.2 72.9 34.8L72.9 34.8Q72.9 35.4 72.4 35.7L72.4 35.7Q72.4 35.7 72.4 35.7L72.4 35.7Q72.7 35.9 72.8 36.2Q72.9 36.4 72.9 36.8L72.9 36.8ZM71.3 34.2Q71.3 34.2 71.3 34.3L71.3 34.3L71.3 35.4Q71.3 35.5 71.3 35.5L71.3 35.5L71.6 35.5Q71.9 35.5 72.0 35.3Q72.2 35.1 72.2 34.9L72.2 34.9Q72.2 34.6 72.0 34.4Q71.9 34.2 71.6 34.2L71.6 34.2L71.3 34.2ZM71.7 37.4Q71.9 37.4 72.1 37.2Q72.2 37.0 72.2 36.7L72.2 36.7Q72.2 36.4 72.1 36.2Q71.9 36.0 71.7 36.0L71.7 36.0L71.3 36.0Q71.3 36.0 71.3 36.0L71.3 36.0L71.3 37.3Q71.3 37.4 71.3 37.4L71.3 37.4L71.7 37.4ZM75.6 38.0Q75.6 38.0 75.6 38.0Q75.6 37.9 75.6 37.9L75.6 37.9L75.6 36.2L75.6 36.2L74.7 33.7Q74.7 33.7 74.7 33.7L74.7 33.7Q74.7 33.6 74.7 33.6L74.7 33.6L75.4 33.6Q75.4 33.6 75.4 33.7L75.4 33.7L75.9 35.3Q75.9 35.3 75.9 35.3Q75.9 35.3 75.9 35.3L75.9 35.3L76.4 33.7Q76.4 33.6 76.5 33.6L76.5 33.6L77.1 33.6Q77.2 33.6 77.2 33.6Q77.2 33.6 77.2 33.7L77.2 33.7L76.3 36.2L76.3 36.2L76.3 37.9Q76.3 37.9 76.3 38.0Q76.3 38.0 76.2 38.0L76.2 38.0L75.6 38.0ZM83.9 34.2Q83.9 34.2 83.9 34.2Q83.9 34.2 83.8 34.2L83.8 34.2L82.5 34.2Q82.5 34.2 82.5 34.3L82.5 34.3L82.5 35.4Q82.5 35.5 82.5 35.5L82.5 35.5L83.3 35.5Q83.3 35.5 83.3 35.5Q83.4 35.5 83.4 35.6L83.4 35.6L83.4 36.0Q83.4 36.1 83.3 36.1Q83.3 36.1 83.3 36.1L83.3 36.1L82.5 36.1Q82.5 36.1 82.5 36.1L82.5 36.1L82.5 37.3Q82.5 37.4 82.5 37.4L82.5 37.4L83.8 37.4Q83.9 37.4 83.9 37.4Q83.9 37.4 83.9 37.4L83.9 37.4L83.9 37.9Q83.9 38.0 83.9 38.0Q83.9 38 83.8 38L83.8 38L81.8 38Q81.8 38 81.7 38.0Q81.7 38.0 81.7 37.9L81.7 37.9L81.7 33.7Q81.7 33.6 81.7 33.6Q81.8 33.6 81.8 33.6L81.8 33.6L83.8 33.6Q83.9 33.6 83.9 33.6Q83.9 33.6 83.9 33.7L83.9 33.7L83.9 34.2ZM85.8 38Q85.7 38 85.7 38.0Q85.7 37.9 85.7 37.9L85.7 37.9L86.6 35.8Q86.6 35.8 86.6 35.8L86.6 35.8L85.7 33.7Q85.7 33.7 85.7 33.7L85.7 33.7Q85.7 33.6 85.8 33.6L85.8 33.6L86.4 33.6Q86.4 33.6 86.4 33.7L86.4 33.7L86.9 35.0Q86.9 35.0 87.0 35.0Q87.0 35.0 87.0 35.0L87.0 35.0L87.5 33.7Q87.5 33.6 87.6 33.6L87.6 33.6L88.1 33.6Q88.2 33.6 88.2 33.6Q88.2 33.7 88.2 33.7L88.2 33.7L87.3 35.8Q87.3 35.8 87.3 35.8L87.3 35.8L88.2 37.9Q88.2 37.9 88.2 37.9L88.2 37.9Q88.2 38 88.1 38L88.1 38L87.6 38Q87.5 38 87.5 37.9L87.5 37.9L87.0 36.6Q87.0 36.6 87.0 36.6Q86.9 36.6 86.9 36.6L86.9 36.6L86.4 37.9Q86.4 38 86.3 38L86.3 38L85.8 38ZM91.2 38.1Q90.7 38.1 90.4 37.7Q90.0 37.4 90.0 36.9L90.0 36.9L90.0 34.7Q90.0 34.2 90.4 33.9Q90.7 33.5 91.2 33.5L91.2 33.5Q91.8 33.5 92.1 33.9Q92.4 34.2 92.4 34.7L92.4 34.7L92.4 36.9Q92.4 37.4 92.1 37.7Q91.8 38.1 91.2 38.1L91.2 38.1ZM91.2 37.4Q91.5 37.4 91.6 37.3Q91.7 37.1 91.7 36.9L91.7 36.9L91.7 34.7Q91.7 34.5 91.6 34.3Q91.5 34.2 91.2 34.2L91.2 34.2Q91.0 34.2 90.9 34.3Q90.8 34.5 90.8 34.7L90.8 34.7L90.8 36.9Q90.8 37.1 90.9 37.3Q91.0 37.4 91.2 37.4L91.2 37.4ZM95.5 38.1Q95.0 38.1 94.6 37.7Q94.3 37.4 94.3 36.9L94.3 36.9L94.3 36.7Q94.3 36.7 94.3 36.7Q94.4 36.7 94.4 36.7L94.4 36.7L95.0 36.7Q95.0 36.7 95.0 36.7Q95.0 36.7 95.0 36.7L95.0 36.7L95.0 36.9Q95.0 37.1 95.2 37.3Q95.3 37.4 95.5 37.4L95.5 37.4Q95.7 37.4 95.8 37.3Q95.9 37.1 95.9 36.9L95.9 36.9Q95.9 36.7 95.9 36.6Q95.8 36.5 95.7 36.4Q95.5 36.3 95.3 36.1L95.3 36.1Q94.9 35.9 94.7 35.7Q94.6 35.5 94.4 35.3Q94.3 35.0 94.3 34.7L94.3 34.7Q94.3 34.2 94.6 33.9Q94.9 33.5 95.4 33.5L95.4 33.5Q96.0 33.5 96.3 33.9Q96.6 34.2 96.6 34.7L96.6 34.7L96.6 34.9Q96.6 34.9 96.6 34.9Q96.6 35.0 96.5 35.0L96.5 35.0L96.0 35.0Q95.9 35.0 95.9 34.9Q95.9 34.9 95.9 34.9L95.9 34.9L95.9 34.7Q95.9 34.5 95.8 34.3Q95.6 34.2 95.4 34.2L95.4 34.2Q95.3 34.2 95.1 34.3Q95.0 34.4 95.0 34.7L95.0 34.7Q95.0 34.9 95.1 35.1Q95.3 35.2 95.6 35.5L95.6 35.5Q96.0 35.8 96.2 36.0Q96.4 36.1 96.5 36.4Q96.6 36.6 96.6 36.9L96.6 36.9Q96.6 37.4 96.3 37.7Q96.0 38.1 95.5 38.1L95.5 38.1ZM100.8 33.6Q100.8 33.6 100.9 33.6Q100.9 33.6 100.9 33.7L100.9 33.7L100.9 34.2Q100.9 34.2 100.9 34.2Q100.8 34.2 100.8 34.2L100.8 34.2L100.0 34.2Q100.0 34.2 100.0 34.3L100.0 34.3L100.0 37.9Q100.0 38.0 100.0 38.0Q99.9 38 99.9 38L99.9 38L99.3 38Q99.3 38 99.3 38.0Q99.2 38.0 99.2 37.9L99.2 37.9L99.2 34.3Q99.2 34.2 99.2 34.2L99.2 34.2L98.5 34.2Q98.4 34.2 98.4 34.2Q98.4 34.2 98.4 34.2L98.4 34.2L98.4 33.7Q98.4 33.6 98.4 33.6Q98.4 33.6 98.5 33.6L98.5 33.6L100.8 33.6ZM102.8 38Q102.8 38 102.8 38.0Q102.8 38.0 102.8 37.9L102.8 37.9L102.8 33.7Q102.8 33.6 102.8 33.6Q102.8 33.6 102.8 33.6L102.8 33.6L103.4 33.6Q103.5 33.6 103.5 33.6Q103.5 33.6 103.5 33.7L103.5 33.7L103.5 37.9Q103.5 38.0 103.5 38.0Q103.5 38 103.4 38L103.4 38L102.8 38ZM106.7 38.1Q106.1 38.1 105.8 37.7Q105.5 37.4 105.5 36.9L105.5 36.9L105.5 34.7Q105.5 34.2 105.8 33.9Q106.1 33.5 106.7 33.5L106.7 33.5Q107.2 33.5 107.5 33.9Q107.9 34.2 107.9 34.7L107.9 34.7L107.9 34.8Q107.9 34.8 107.8 34.9Q107.8 34.9 107.8 34.9L107.8 34.9L107.2 34.9Q107.1 34.9 107.1 34.8L107.1 34.8L107.1 34.7Q107.1 34.5 107.0 34.3Q106.9 34.2 106.7 34.2L106.7 34.2Q106.5 34.2 106.3 34.3Q106.2 34.5 106.2 34.7L106.2 34.7L106.2 36.9Q106.2 37.1 106.3 37.3Q106.5 37.4 106.7 37.4L106.7 37.4Q106.9 37.4 107.0 37.3Q107.1 37.1 107.1 36.9L107.1 36.9L107.1 36.8Q107.1 36.7 107.1 36.7Q107.2 36.7 107.2 36.7L107.2 36.7L107.8 36.7Q107.8 36.7 107.8 36.7Q107.9 36.8 107.9 36.8L107.9 36.8L107.9 36.9Q107.9 37.4 107.5 37.7Q107.2 38.1 106.7 38.1L106.7 38.1Z" fill="currentColor"/></svg>';
