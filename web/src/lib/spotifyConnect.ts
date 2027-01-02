/**
 * The walker's own Spotify app, driven from the walk (ADR 246): the walker signs in to Spotify once, from the browser, with the
 * authorization code flow and PKCE — no secret, nothing sent to Akoste's servers — and the page pauses and resumes what plays in
 * their Spotify app, on their phone, while a place or a guide is told. Spotify asks for Premium to be driven so; the tokens stay on
 * the device.
 */

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'user-read-playback-state user-modify-playback-state';
const KEPT = 'akoste.spotify';
const ASKED = 'akoste.spotify.asked';

type Tokens = { access: string; refresh: string; expiresAt: number };

/** What plays in the walker's Spotify app, if anything: the device and the track. */
export type SpotifyNow = { playing: boolean; device: string | null; track: string | null; volume: number | null };

/** Why Spotify did not do what was asked: not signed in, no Spotify open, not Premium, or it did not answer. */
export type SpotifyRefusal = 'signedOut' | 'noDevice' | 'premium' | 'failed';

/** Akoste's application at Spotify, named by the page (its id is public); none, and the walk embeds Spotify's player instead. */
export function spotifyClient(): string | null {
  const id = document.querySelector<HTMLMetaElement>('meta[name="akoste-spotify-client"]')?.content.trim();
  return id ? id : null;
}

/**
 * Where Spotify sends the walker back: one address for both languages, the one registered at Spotify, which sends them on to the
 * walk in the language they left it from, with Spotify's answer.
 */
const CALLBACK = () => `${location.origin}/spotify/callback`;
/** The walk page itself, without Spotify's answer. */
const backHere = () => location.origin + location.pathname;

function kept(): Tokens | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Tokens | null;
    return t && t.access && t.refresh ? t : null;
  } catch {
    return null;
  }
}
function keep(t: Tokens | null) {
  try {
    if (t) localStorage.setItem(KEPT, JSON.stringify(t));
    else localStorage.removeItem(KEPT);
  } catch {
    /* a private window keeps nothing: the walker signs in again next time */
  }
}

export const spotifySignedIn = () => kept() !== null;

export function spotifySignOut() {
  keep(null);
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** Sends the walker to Spotify to let Akoste drive their app; they come back to this page, through the callback. */
export async function spotifySignIn(): Promise<void> {
  const client = spotifyClient();
  if (!client) return;
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  );
  sessionStorage.setItem(ASKED, JSON.stringify({ verifier, state, back: location.pathname }));
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: client,
    scope: SCOPES,
    redirect_uri: CALLBACK(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
  });
  location.assign(`${ACCOUNTS}/authorize?${query}`);
}

async function tokens(body: Record<string, string>): Promise<Tokens | null> {
  const answer = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  }).catch(() => null);
  if (!answer?.ok) return null;
  const data = (await answer.json()) as { access_token: string; refresh_token?: string; expires_in: number };
  return {
    access: data.access_token,
    refresh: data.refresh_token ?? kept()?.refresh ?? '',
    // A minute early: a token is never sent in its last seconds.
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
}

/**
 * Back from Spotify: the code exchanged for the tokens, kept on the device, and the address cleaned. Resolves to true when the
 * walker came back signed in, false when they said no or the exchange failed, null when they did not come from Spotify.
 */
export async function spotifyComeBack(): Promise<boolean | null> {
  const query = new URLSearchParams(location.search);
  const code = query.get('code');
  const state = query.get('state');
  if (!code && !query.get('error')) return null;
  history.replaceState(null, '', backHere() + location.hash);
  const asked = JSON.parse(sessionStorage.getItem(ASKED) ?? 'null') as { verifier: string; state: string } | null;
  sessionStorage.removeItem(ASKED);
  const client = spotifyClient();
  if (!code || !asked || asked.state !== state || !client) return false;
  const got = await tokens({
    grant_type: 'authorization_code',
    code,
    redirect_uri: CALLBACK(),
    client_id: client,
    code_verifier: asked.verifier,
  });
  keep(got);
  return got !== null;
}

async function access(): Promise<string | null> {
  const t = kept();
  if (!t) return null;
  if (Date.now() < t.expiresAt) return t.access;
  const client = spotifyClient();
  const fresh = client
    ? await tokens({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: client })
    : null;
  keep(fresh);
  return fresh?.access ?? null;
}

async function call(method: 'GET' | 'PUT', path: string): Promise<Response | SpotifyRefusal> {
  const token = await access();
  if (!token) return 'signedOut';
  const answer = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${token}` } }).catch(
    () => null,
  );
  if (!answer) return 'failed';
  if (answer.status === 401) {
    keep(null);
    return 'signedOut';
  }
  if (answer.status === 404) return 'noDevice';
  // Spotify answers 403 to a walker without Premium, and also to a pause of what is already paused: only the first is said.
  if (answer.status === 403) {
    const why = (await answer.json().catch(() => null)) as { error?: { reason?: string } } | null;
    return why?.error?.reason === 'PREMIUM_REQUIRED' ? 'premium' : 'failed';
  }
  return answer.ok ? answer : 'failed';
}

/** What plays in the walker's Spotify app now; null when nothing is open there. */
export async function spotifyNow(): Promise<SpotifyNow | null | SpotifyRefusal> {
  const answer = await call('GET', '/me/player');
  if (typeof answer === 'string') return answer === 'noDevice' ? null : answer;
  if (answer.status === 204) return null;
  const data = (await answer.json()) as {
    is_playing: boolean;
    device?: { name?: string; volume_percent?: number | null } | null;
    item?: { name?: string; artists?: { name: string }[] } | null;
  };
  const artists = data.item?.artists?.map(a => a.name).join(', ');
  return {
    playing: data.is_playing,
    device: data.device?.name ?? null,
    track: data.item?.name ? (artists ? `${data.item.name} · ${artists}` : data.item.name) : null,
    volume: data.device?.volume_percent ?? null,
  };
}

/** Pauses, or plays again, what the walker's Spotify app plays; a refusal says why, nothing says it is done. */
export async function spotifyPlay(play: boolean): Promise<SpotifyRefusal | null> {
  const answer = await call('PUT', play ? '/me/player/play' : '/me/player/pause');
  return typeof answer === 'string' ? answer : null;
}

/** Sets the volume of the walker's Spotify app, from 0 to 100; a refusal says why (some devices do not let it be set). */
export async function spotifyVolume(percent: number): Promise<SpotifyRefusal | null> {
  const answer = await call(
    'PUT',
    `/me/player/volume?volume_percent=${Math.round(Math.max(0, Math.min(100, percent)))}`,
  );
  return typeof answer === 'string' ? answer : null;
}
