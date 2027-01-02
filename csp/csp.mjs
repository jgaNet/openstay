/**
 * The Content-Security-Policy of the site's pages, written once. The site is static files on GitHub Pages, which sends no header of
 * ours: the policy is a `<meta http-equiv="Content-Security-Policy">` right after each page's `<meta charset>`, before any script.
 * Two commands keep the pages in step with this file:
 *
 *   yarn csp:apply   writes the policy in every page of site/ (the indexable pages `yarn site:pages` writes carry their own,
 *                    src/Bootstrap/Site/indexablePages.ts, and are not here).
 *   yarn csp:check   refuses a page whose policy is not the one this file writes.
 *
 * What a page may reach is what it loads: every page talks to the one API (PUBLIC_URL of the production configuration, the
 * address its `<meta name="akoste-api">` names) and to the site itself; a page that loads map.js also reaches Leaflet on cdnjs,
 * the OpenStreetMap tiles and Nominatim; the account's pages (ACCOUNT), the QR code library on cdnjs; the payouts page
 * (PAYOUTS), Stripe's Connect.js. The
 * development addresses (http://localhost, http://127.0.0.1) are allowed to connect to, for `?api=` on a local page (api.js).
 *
 * What a <meta> cannot carry: frame-ancestors, report-uri and sandbox are header-only, so the site's pages can still be framed
 * (the embed widget is made to be). And the pages' scripts are partly inline (window.AKOSTE_UI = …, the home page's): they are
 * hand-written, no generator writes them, so script-src keeps 'unsafe-inline' rather than hashes that every edit would break;
 * what the policy holds is where a page may send what it reads (connect-src) and load code from, plugins and <base>.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(ROOT, 'web', 'static');
const say = text => process.stdout.write(`${text}\n`);
const complain = text => process.stderr.write(`${text}\n`);

/** The folders `yarn site:pages` writes when the site is published (never committed): their pages carry their own policy. */
const GENERATED = ['logements', 'villes', 'etablissements', 'en/homes', 'en/cities', 'en/establishments'];

/** The production API's origin, as the production configuration declares it. */
function apiOrigin() {
  const env = readFileSync(join(ROOT, 'deployments/k8s/production/config.env'), 'utf8');
  const url = /^PUBLIC_URL=(.+)$/m.exec(env)?.[1]?.trim();
  if (!url) throw new Error('deployments/k8s/production/config.env: no PUBLIC_URL');
  return new URL(url).origin;
}
const API = apiOrigin();

const CDNJS = 'https://cdnjs.cloudflare.com';
const LOCAL = ['http://localhost:*', 'http://127.0.0.1:*'];
// Connect.js and the frames it opens (onboarding, management): Stripe's hosts and its CDN, on the payouts page only.
const STRIPE = [
  'https://connect-js.stripe.com',
  'https://js.stripe.com',
  'https://*.stripe.com',
  'https://*.stripecdn.com',
];

// The pages whose client draws a QR code (the account's two-factor setup, from cdnjs), and the payouts page (Connect.js), by
// route, in either language: what the site's scripts account.js and payouts.js loaded, before the client replaced them (ADR 234).
const ACCOUNT = ['account', 'login', 'signup', 'reset'];
const PAYOUTS = ['host/payouts'];
// The walk (ADR 245): Spotify's player, embedded, and the script that drives it: a loader from open.spotify.com that adds a
// second script from Spotify's CDN, built so that it evaluates its modules from strings. That page alone allows 'unsafe-eval':
// without it the player never comes, and without the script the music could not pause while a place is told.
const SPOTIFY = 'https://open.spotify.com';
const SPOTIFY_SCRIPTS = [SPOTIFY, 'https://embed-cdn.spotifycdn.com', "'unsafe-eval'"];
// The walker's own Spotify app, driven from the walk (ADR 246): Spotify's sign-in exchanges its code there, and its API pauses and
// plays again what the app plays.
const SPOTIFY_CONNECT = ['https://accounts.spotify.com', 'https://api.spotify.com'];
// The way to the next place, drawn in the walk (ADR 247): MapLibre from cdnjs, which draws in workers it makes from blobs,
// OpenFreeMap's style, tiles, fonts and pictures, and OpenStreetMap's routing service on foot (the FOSSGIS one).
const WALK_WAY = ['https://tiles.openfreemap.org', 'https://routing.openstreetmap.de'];

/** The route of a document of web/static: `en/host/payouts/index.html` → `host/payouts`. */
export const routeOf = name =>
  name
    .replace(/^web\/static\//, '')
    .replace(/^en(\/|$)/, '')
    .replace(/\/?index\.html$/, '');

/** The policy of a page, from the scripts it loads and its route. */
export function policyOf(text, route = '') {
  const loads = name => new RegExp(`<script[^>]*\\ssrc="[^"]*\\b${name.replace('.', '\\.')}"`).test(text);
  const map = loads('map.js');
  const qr = ACCOUNT.includes(route);
  const payouts = PAYOUTS.includes(route);
  const places = loads('places.js');
  const walk = route === 'walk';
  const directives = [
    ['default-src', ["'self'"]],
    [
      'script-src',
      [
        "'self'",
        "'unsafe-inline'",
        ...(map || qr || walk ? [CDNJS] : []),
        ...(payouts ? STRIPE : []),
        ...(walk ? SPOTIFY_SCRIPTS : []),
      ],
    ],
    ['style-src', ["'self'", "'unsafe-inline'", ...(map || walk ? [CDNJS] : [])]],
    ['img-src', ["'self'", 'data:', 'blob:', 'https:']],
    // The steps of a visit's guide told by Akoste's own voice (ADR 240): their MP3, in the photos' store.
    ['media-src', ["'self'", 'blob:', 'https:']],
    ['font-src', ["'self'"]],
    [
      'connect-src',
      [
        "'self'",
        API,
        ...(map ? ['https://nominatim.openstreetmap.org'] : []),
        ...(places ? ['https://photon.komoot.io'] : []),
        ...(payouts ? STRIPE : []),
        ...(walk ? [...SPOTIFY_CONNECT, ...WALK_WAY] : []),
        ...LOCAL,
      ],
    ],
    ...(walk ? [['worker-src', ["'self'", 'blob:']]] : []),
    ['frame-src', ["'self'", ...(payouts ? STRIPE : []), ...(walk ? [SPOTIFY] : [])]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
  ];
  return directives.map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ');
}

const META = /<meta http-equiv="Content-Security-Policy" content="[^"]*" \/>\n[ \t]*/;
const CHARSET = /<meta charset="utf-8" \/>\n([ \t]*)/;

/** The page as this file writes it. */
export function render(text, name) {
  const api = /<meta name="akoste-api" content="([^"]*)"/.exec(text)?.[1];
  if (api && new URL(api).origin !== API)
    throw new Error(`${name}: its API (${api}) is not the production API (${API}) the policy lets it reach`);
  const without = text.replace(META, '');
  const charset = CHARSET.exec(without);
  if (!charset) throw new Error(`${name}: no <meta charset="utf-8" /> to write the policy after`);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policyOf(text, routeOf(name))}" />\n${charset[1]}`;
  const at = charset.index + charset[0].length;
  return without.slice(0, at) + meta + without.slice(at);
}

function pages(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    const name = relative(SITE, path);
    if (entry.isDirectory()) return GENERATED.includes(name) ? [] : pages(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode !== 'apply' && mode !== 'check') {
    complain('usage: node csp/csp.mjs apply|check');
    process.exit(2);
  }
  let stale = 0;
  const files = pages(SITE);
  for (const file of files) {
    const name = relative(ROOT, file);
    const text = readFileSync(file, 'utf8');
    const next = render(text, name);
    if (text === next) continue;
    if (mode === 'apply') {
      writeFileSync(file, next);
      say(`wrote ${name}`);
    } else {
      complain(`${name}: its Content-Security-Policy is not the one csp/csp.mjs writes; run yarn csp:apply`);
      stale += 1;
    }
  }
  if (stale) process.exit(1);
  if (mode === 'check') say(`csp: ${files.length} pages carry the policy csp/csp.mjs writes`);
}
