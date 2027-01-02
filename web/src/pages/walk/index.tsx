import { useEffect, useRef, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { useSignedInBackHere } from '@web/hooks/useSignedInBackHere';
import { lang, S } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { TripSummary } from '@web/lib/travellerToday';
import type { Visit, VisitGuide } from '@web/lib/trip';
import {
  ASK_AGAIN_METRES,
  metres,
  nextPlace,
  placeToTell,
  sayNext,
  tellingOf,
  type Point,
  type WalkPlace,
} from '@web/lib/walk';

const COPY = {
  fr: {
    title: 'Balade',
    lede: 'Marchez en musique : Akoste raconte les lieux devant lesquels vous passez, puis vous indique le suivant.',
    music: 'Musique',
    spotify: 'Spotify',
    radio: 'Radio FIP',
    playlist: 'Lien d’une playlist ou d’un album Spotify',
    load: 'Charger',
    spotifyHint:
      'Connectez-vous à Spotify dans ce navigateur pour écouter les morceaux en entier ; sinon, choisissez la radio.',
    start: 'Commencer la balade',
    stop: 'Arrêter',
    skip: 'Passer',
    screen: 'Gardez l’écran allumé : le navigateur ne suit votre position que pendant que la page est affichée.',
    locating: 'Recherche de votre position…',
    around: (n: number) =>
      n > 1 ? `${n} lieux autour de vous.` : n === 1 ? 'Un lieu autour de vous.' : 'Aucun lieu connu autour de vous.',
    telling: 'En ce moment',
    next: 'Ensuite',
    away: (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`),
    follow: 'Y aller',
    heard: (n: number) => (n > 1 ? `${n} lieux entendus` : `${n} lieu entendu`),
    nothingNext: 'Plus rien à moins d’un kilomètre et demi : continuez, Akoste vous dira le prochain.',
    guideOf: 'Le guide de cette visite',
    openGuide: 'Écouter tout le guide',
    denied: 'Votre position n’est pas disponible : autorisez-la pour vous balader avec Akoste.',
    notOpen: 'Le mode balade est réservé à quelques comptes pour l’instant.',
    failed: 'Les lieux autour de vous ne répondent pas pour l’instant : réessayez dans un moment.',
    notConfigured: 'Les lieux à visiter ne sont pas encore ouverts sur Akoste.',
    noVoice: 'Ce navigateur ne sait pas lire à voix haute : les lieux s’affichent seulement.',
    arrow: (where: string) => `Direction : ${where}`,
  },
  en: {
    title: 'Walk',
    lede: 'Walk with music: Akoste tells the places you pass by, then points to the next one.',
    music: 'Music',
    spotify: 'Spotify',
    radio: 'FIP radio',
    playlist: 'Link of a Spotify playlist or album',
    load: 'Load',
    spotifyHint: 'Sign in to Spotify in this browser to hear whole tracks; otherwise, choose the radio.',
    start: 'Start walking',
    stop: 'Stop',
    skip: 'Skip',
    screen: 'Keep the screen on: the browser follows your position only while the page is shown.',
    locating: 'Finding your position…',
    around: (n: number) =>
      n > 1 ? `${n} places around you.` : n === 1 ? 'One place around you.' : 'No known place around you.',
    telling: 'Now',
    next: 'Next',
    away: (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`),
    follow: 'Go there',
    heard: (n: number) => (n > 1 ? `${n} places heard` : `${n} place heard`),
    nothingNext: 'Nothing else within a kilometre and a half: walk on, Akoste will tell you the next one.',
    guideOf: 'This visit’s guide',
    openGuide: 'Listen to the whole guide',
    denied: 'Your position is not available: allow it to walk with Akoste.',
    notOpen: 'The walk mode is reserved to a few accounts for now.',
    failed: 'The places around you do not answer for now: try again in a moment.',
    notConfigured: 'Places to visit are not open on Akoste yet.',
    noVoice: 'This browser cannot read aloud: the places are only shown.',
    arrow: (where: string) => `Direction: ${where}`,
  },
};

/** FIP, Radio France's music radio (ADR 245): its public stream. */
export const FIP_STREAM = 'https://icecast.radiofrance.fr/fip-hifi.aac';
/** A calm playlist to start with, until the walker loads their own. */
const DEFAULT_SPOTIFY = 'spotify:playlist:37i9dQZF1DX4sWSpwq3LiO';

type Music = 'spotify' | 'radio';
type SpotifyController = {
  loadUri(uri: string): void;
  play(): void;
  pause(): void;
  resume(): void;
  addListener(event: string, listener: (e: { data: { isPaused: boolean } }) => void): void;
};
type SpotifyApi = {
  createController(
    element: HTMLElement,
    options: { uri: string; width?: string | number; height?: number },
    ready: (controller: SpotifyController) => void,
  ): void;
};

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyApi) => void;
  }
}

/** A Spotify link (open.spotify.com/playlist/…, /album/…, /track/…) or URI as the URI the player takes; null for anything else. */
export function spotifyUri(text: string): string | null {
  const t = text.trim();
  const uri = /^spotify:(playlist|album|track|artist|episode|show):([A-Za-z0-9]+)$/.exec(t);
  if (uri) return t;
  const link =
    /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(playlist|album|track|artist|episode|show)\/([A-Za-z0-9]+)/.exec(
      t,
    );
  return link ? `spotify:${link[1]}:${link[2]}` : null;
}

let spotifyApi: Promise<SpotifyApi> | null = null;
/** Spotify's script that drives its embedded player, loaded once. */
function loadSpotify(): Promise<SpotifyApi> {
  spotifyApi ??= new Promise(resolve => {
    window.onSpotifyIframeApiReady = api => resolve(api);
    const script = document.createElement('script');
    script.src = 'https://open.spotify.com/embed/iframe-api/v1';
    script.async = true;
    document.head.appendChild(script);
  });
  return spotifyApi;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The visits of the trip under way that have a guide and a point: the walk tells their guide when the walker passes by. */
async function guidedVisits(auth: string): Promise<WalkPlace[]> {
  const mine = await S().call<TripSummary[]>('/trips/mine', { auth });
  const day = today();
  const trip = (mine.data ?? []).find(t => t.from <= day && day <= t.to);
  if (!trip) return [];
  const read = await S().call<{ visits: Visit[] }>(`/trips/${encodeURIComponent(trip.id)}`, { auth });
  return (read.data?.visits ?? [])
    .filter(v => v.guide && v.place?.lat != null && v.place?.lng != null)
    .map(v => ({
      id: `visit:${v.id}`,
      title: v.title,
      kind: 'visit' as const,
      point: { lat: v.place!.lat!, lng: v.place!.lng! },
      summary: null,
      tripId: trip.id,
    }));
}

/**
 * « Balade » (walk/, ADR 245): music (Spotify embedded, FIP as the fallback) while the walker walks; within 50 metres of a place not
 * heard yet, the music pauses and the device's voice tells it (a visit with a guide tells its guide's introduction), then points to
 * the nearest place not heard yet, and the music comes back. The position is followed only while the page is shown; what was heard
 * is kept on the device for the walk.
 */
export default function WalkPage() {
  const copy = COPY[lang()];
  const auth = useSignedInBackHere('../login/');
  const [music, setMusic] = useState<Music>('spotify');
  const [link, setLink] = useState('');
  const [walking, setWalking] = useState(false);
  const show = useAlert(state => state.show);
  const setSaid = (said: { kind: 'error' | 'info'; text: string } | null) => {
    if (said) show(said.kind === 'error' ? 'error' : 'notice', said.text);
  };
  const [at, setAt] = useState<Point | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [places, setPlaces] = useState<WalkPlace[] | null>(null);
  const [telling, setTelling] = useState<WalkPlace | null>(null);
  const [heard, setHeard] = useState<Set<string>>(() => new Set());
  const spotifyBox = useRef<HTMLDivElement>(null);
  const spotify = useRef<SpotifyController | null>(null);
  const radio = useRef<HTMLAudioElement | null>(null);
  const musicOn = useRef(false);
  const asked = useRef<Point | null>(null);
  const watch = useRef<number | null>(null);
  const lock = useRef<{ release(): Promise<void> } | null>(null);
  const visits = useRef<WalkPlace[]>([]);
  const speaking = useRef(false);

  // The Spotify player, embedded while Spotify is the music.
  useEffect(() => {
    if (music !== 'spotify' || !spotifyBox.current) return;
    let gone = false;
    void loadSpotify().then(api => {
      if (gone || !spotifyBox.current) return;
      const box = document.createElement('div');
      spotifyBox.current.replaceChildren(box);
      api.createController(
        box,
        { uri: spotifyUri(link) ?? DEFAULT_SPOTIFY, width: '100%', height: 152 },
        controller => {
          spotify.current = controller;
          controller.addListener('playback_update', e => (musicOn.current = !e.data.isPaused));
        },
      );
    });
    return () => {
      gone = true;
      spotify.current = null;
    };
  }, [music]);

  const pauseMusic = () => {
    if (music === 'spotify') spotify.current?.pause();
    else radio.current?.pause();
  };
  const resumeMusic = () => {
    if (music === 'spotify') spotify.current?.resume();
    else void radio.current?.play().catch(() => undefined);
  };

  /** Says `text` with the device's voice; resolves when it ends (at once where there is no voice). */
  const speak = (text: string) =>
    new Promise<void>(resolve => {
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return resolve();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang() === 'fr' ? 'fr-FR' : 'en-GB';
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      synth.speak(utterance);
    });

  /** What a place says: a site its summary; a visit with a guide its guide's introduction, or its first step. */
  const textOf = async (place: WalkPlace): Promise<string> => {
    if (place.kind !== 'visit' || !place.tripId || !auth) return tellingOf(place);
    const visitId = place.id.replace(/^visit:/, '');
    const guide = await S().call<VisitGuide>(
      `/trips/${encodeURIComponent(place.tripId)}/visits/${encodeURIComponent(visitId)}/guide`,
      { auth },
    );
    const first = guide.data?.steps[0];
    const words = guide.data?.introduction || first?.narration || first?.history || null;
    return tellingOf({ title: guide.data?.title ?? place.title, summary: words });
  };

  const tell = async (place: WalkPlace, from: Point, everything: WalkPlace[], heardNow: Set<string>) => {
    speaking.current = true;
    setTelling(place);
    const after = new Set(heardNow).add(place.id);
    setHeard(after);
    const wasOn = musicOn.current || music === 'radio';
    pauseMusic();
    await speak(await textOf(place));
    const next = nextPlace(everything, from, after);
    if (next && speaking.current) await speak(sayNext(next, heading, lang()));
    if (wasOn && walkingRef.current) resumeMusic();
    speaking.current = false;
    setTelling(null);
  };

  const walkingRef = useRef(false);
  const ask = async (point: Point) => {
    if (!auth) return;
    asked.current = point;
    const answer = await S().call<{ places: { id: string; title: string; summary: string | null; place: Point }[] }>(
      `/walks/places?lat=${point.lat.toFixed(5)}&lng=${point.lng.toFixed(5)}&lang=${lang()}`,
      { auth },
    );
    const error = (answer.data as unknown as { error?: string } | null)?.error;
    if (answer.status === 403) return stop(copy.notOpen);
    if (answer.status >= 400 || !answer.data) {
      setSaid({ kind: 'error', text: error === 'TourismNotConfigured' ? copy.notConfigured : copy.failed });
      return;
    }
    const sites: WalkPlace[] = answer.data.places.map(p => ({
      id: p.id,
      title: p.title,
      kind: 'site',
      point: { lat: p.place.lat, lng: p.place.lng },
      summary: p.summary,
    }));
    setPlaces([...visits.current, ...sites]);
  };

  // Each new position: ask again past 500 metres, and tell the place within 50 metres not heard yet.
  useEffect(() => {
    if (!walking || !at || !places || speaking.current) return;
    if (asked.current && metres(asked.current, at) > ASK_AGAIN_METRES) void ask(at);
    const place = placeToTell(places, at, heard);
    if (place) void tell(place, at, places, heard);
  }, [walking, at, places]);

  const start = async () => {
    if (!auth) return;
    setSaid(window.speechSynthesis ? null : { kind: 'info', text: copy.noVoice });
    if (!navigator.geolocation) return setSaid({ kind: 'error', text: copy.denied });
    walkingRef.current = true;
    setWalking(true);
    setPlaces(null);
    // A word said at the gesture unlocks the voice on a phone.
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
    if (music === 'spotify') spotify.current?.play();
    else void radio.current?.play().catch(() => undefined);
    musicOn.current = true;
    try {
      lock.current =
        (await (
          navigator as Navigator & { wakeLock?: { request(kind: 'screen'): Promise<{ release(): Promise<void> }> } }
        ).wakeLock?.request('screen')) ?? null;
    } catch {
      lock.current = null;
    }
    visits.current = await guidedVisits(auth).catch(() => []);
    watch.current = navigator.geolocation.watchPosition(
      position => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        if (position.coords.heading != null && Number.isFinite(position.coords.heading))
          setHeading(position.coords.heading);
        setAt(point);
        if (!asked.current) void ask(point);
      },
      // Only a refusal stops the walk; a position lost a moment (a street of tall walls, a tunnel) comes back by itself.
      error => {
        if (error.code === error.PERMISSION_DENIED) stop(copy.denied);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
  };

  const stop = (why?: string) => {
    walkingRef.current = false;
    speaking.current = false;
    window.speechSynthesis?.cancel();
    if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    void lock.current?.release().catch(() => undefined);
    lock.current = null;
    asked.current = null;
    pauseMusic();
    setWalking(false);
    setTelling(null);
    if (why) setSaid({ kind: 'error', text: why });
  };
  useEffect(() => () => stop(), []);

  const skip = () => window.speechSynthesis?.cancel();
  const next = walking && at && places ? nextPlace(places, at, heard) : null;
  const turn = next ? (next.bearing - (heading ?? 0) + 360) % 360 : 0;

  return (
    <div class="account-col">
      <section id="walk" class="walk">
        <h1>{copy.title}</h1>
        <p class="lede">{copy.lede}</p>
        <Alert />
        {!walking ? (
          <div class="walk-go">
            <button type="button" class="pill-btn primary" data-action="walk-start" onClick={() => void start()}>
              {copy.start}
            </button>
            <p class="muted">{copy.screen}</p>
          </div>
        ) : (
          <div class="today-card walk-now" aria-live="polite">
            {!at || !places ? (
              <p class="muted">{copy.locating}</p>
            ) : (
              <>
                <p class="muted walk-count">
                  {copy.around(places.length)} · {copy.heard(heard.size)}
                </p>
                {telling && (
                  <div class="walk-telling" data-place={telling.id}>
                    <span class="walk-label">{telling.kind === 'visit' ? copy.guideOf : copy.telling}</span>
                    <strong>{telling.title}</strong>
                    <button type="button" class="pill-btn" data-action="walk-skip" onClick={skip}>
                      {copy.skip}
                    </button>
                  </div>
                )}
                {next ? (
                  <div class="walk-next" data-place={next.place.id}>
                    <span
                      class="walk-arrow"
                      role="img"
                      aria-label={copy.arrow(sayNext(next, heading, lang()))}
                      style={{ transform: `rotate(${Math.round(turn)}deg)` }}
                    >
                      ↑
                    </span>
                    <span class="walk-next-text">
                      <span class="walk-label">{copy.next}</span>
                      <strong>{next.place.title}</strong>
                      <span class="muted">{copy.away(next.metres)}</span>
                    </span>
                    <a
                      class="pill-btn"
                      target="_blank"
                      rel="noopener"
                      href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${at.lat}%2C${at.lng}%3B${next.place.point.lat}%2C${next.place.point.lng}`}
                    >
                      {copy.follow}
                    </a>
                  </div>
                ) : (
                  <p class="muted">{copy.nothingNext}</p>
                )}
              </>
            )}
            <button type="button" class="pill-btn walk-stop" data-action="walk-stop" onClick={() => stop()}>
              {copy.stop}
            </button>
          </div>
        )}
        <div class="today-card walk-music">
          <div class="walk-switch" role="group" aria-label={copy.music}>
            {(['spotify', 'radio'] as const).map(each => (
              <button
                key={each}
                type="button"
                data-music={each}
                aria-pressed={music === each ? 'true' : 'false'}
                onClick={() => {
                  pauseMusic();
                  setMusic(each);
                }}
              >
                {each === 'spotify' ? copy.spotify : copy.radio}
              </button>
            ))}
          </div>
          {music === 'spotify' ? (
            <>
              <div class="walk-spotify" ref={spotifyBox} />
              <form
                class="walk-link"
                onSubmit={e => {
                  e.preventDefault();
                  const uri = spotifyUri(link);
                  if (uri) spotify.current?.loadUri(uri);
                }}
              >
                <input
                  type="url"
                  inputMode="url"
                  name="playlist"
                  aria-label={copy.playlist}
                  placeholder={copy.playlist}
                  value={link}
                  onInput={e => setLink((e.currentTarget as HTMLInputElement).value)}
                />
                <button type="submit" class="pill-btn">
                  {copy.load}
                </button>
              </form>
              <p class="muted walk-hint">{copy.spotifyHint}</p>
            </>
          ) : (
            <audio ref={radio} src={FIP_STREAM} preload="none" controls class="walk-radio" />
          )}
        </div>
      </section>
    </div>
  );
}
