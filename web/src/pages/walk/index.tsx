import { useEffect, useRef, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { VisitGuidePlayer } from '@web/components/organisms/VisitGuide';
import { useCommand } from '@web/hooks/useCommand';
import { useSignedInBackHere } from '@web/hooks/useSignedInBackHere';
import { useTrip } from '@web/stores/trip';
import { lang, S } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { TripSummary } from '@web/lib/travellerToday';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { WalkRouteMap } from '@web/components/organisms/WalkRouteMap';
import { routeOnFoot } from '@web/lib/walkRoute';
import {
  spotifyClient,
  spotifyComeBack,
  spotifyNow,
  spotifyPlay,
  spotifyVolume,
  spotifySignedIn,
  spotifySignIn,
  spotifySignOut,
  type SpotifyNow,
  type SpotifyRefusal,
} from '@web/lib/spotifyConnect';
import type { Visit, VisitGuide } from '@web/lib/trip';
import {
  ASK_AGAIN_METRES,
  placeNear,
  metres,
  bearing,
  placeToTell,
  sayNext,
  tellingOf,
  type Point,
  type WalkPlace,
  inMetres,
  nextTurn,
  offRoute,
  turnOf,
  type WalkRoute,
} from '@web/lib/walk';

const COPY = {
  fr: {
    title: 'Balade',
    mapBig: 'Agrandir la carte',
    mapSmall: 'Réduire la carte',
    minutes: (n: number) => `≈ ${n} min`,
    mapHere: 'Carte autour de vous',
    lede: 'Marchez en musique : Akoste raconte les lieux devant lesquels vous passez ; touchez le disque pour voir ceux autour.',
    music: 'Musique',
    spotify: 'Spotify',
    radio: 'Radio FIP',
    radioBy: 'Radio France · en direct',
    radioLive: 'En direct',
    radioPlay: 'Écouter FIP',
    radioPause: 'Mettre FIP en pause',
    playlist: 'Lien d’une playlist ou d’un album Spotify',
    load: 'Charger',
    spotifyApp:
      'Votre musique joue dans l’app Spotify du téléphone, même écran éteint : Akoste la met en pause quand il raconte un lieu, puis la relance. Spotify demande un compte Premium.',
    spotifySignIn: 'Se connecter à Spotify',
    spotifyPauses: 'Akoste la met en pause quand il raconte un lieu, puis la relance.',
    spotifyPause: 'Mettre Spotify en pause',
    spotifyResume: 'Relancer Spotify',
    spotifySignOut: 'Se déconnecter',
    spotifyOpen: 'Ouvrir Spotify',
    spotifyRefresh: 'Actualiser',
    spotifyPlaying: (device: string) => `En cours sur ${device}`,
    spotifyPaused: (device: string) => `En pause sur ${device}`,
    spotifyNothing: 'Rien ne joue : lancez votre musique dans l’app Spotify, puis revenez ici.',
    spotifyPremium: 'Spotify ne se laisse piloter qu’avec un compte Premium : choisissez la radio.',
    spotifyFailed: 'Spotify ne répond pas pour l’instant : réessayez dans un moment.',
    spotifyRefused: 'La connexion à Spotify n’a pas abouti.',
    spotifyHint:
      'Connectez-vous à Spotify dans ce navigateur pour écouter les morceaux en entier ; sinon, choisissez la radio.',
    start: 'Commencer la balade',
    stop: 'Arrêter',
    pocket: 'Mode poche',
    pocketHint: 'L’écran reste allumé mais noir : mettez le téléphone dans la poche.',
    pocketLabel: 'Mode poche : l’écran est noir et verrouillé',
    pocketExit: 'Maintenir pour déverrouiller',
    skip: 'Passer',
    screen:
      'Le navigateur ne suit votre position que pendant que la page est affichée : l’écran reste allumé, et le mode poche le passe au noir.',
    locating: 'Recherche de votre position…',
    around: (n: number) =>
      n > 1 ? `${n} lieux autour de vous.` : n === 1 ? 'Un lieu autour de vous.' : 'Aucun lieu connu autour de vous.',
    telling: 'En ce moment',
    next: 'Ensuite',
    headingTo: 'En route vers',
    cancel: 'Annuler',
    away: (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`),
    follow: 'Y aller',
    wayMap: (place: string) => `Carte de l’itinéraire à pied jusqu’à ${place}`,
    waySummary: (m: string, minutes: number) => `${m} à pied · ${minutes} min`,
    wayClose: 'Fermer l’itinéraire',
    sayTurns: 'Consignes à voix haute',
    wayGoogle: 'Ouvrir dans Google Maps',
    wayFailed: 'L’itinéraire n’a pas pu être calculé : suivez la flèche, ou ouvrez Google Maps.',
    wayMapFailed: 'La carte n’a pas pu être chargée.',
    heard: (n: number) => (n > 1 ? `${n} lieux entendus` : `${n} lieu entendu`),
    walkingNow: 'Balade en cours',
    mapHint: 'Touchez le disque pour les voir.',
    mapPick: 'Touchez un lieu pour y aller.',
    mapAround: 'Voir les lieux autour',
    mapClose: 'Revenir au disque',
    guideOf: 'Le guide de cette visite',
    openGuide: 'Écouter tout le guide',
    youAreAt: 'Vous êtes à',
    guideReady: (title: string) =>
      `Le guide complet de ${title} vous attend : touchez « Écouter tout le guide » quand vous voulez.`,
    notNow: 'Pas maintenant',
    pocketGuide: 'Maintenir pour écouter le guide',
    denied: 'Votre position n’est pas disponible : autorisez-la pour vous balader avec Akoste.',
    notOpen: 'Le mode balade est réservé à quelques comptes pour l’instant.',
    failed: 'Les lieux autour de vous ne répondent pas pour l’instant : réessayez dans un moment.',
    notConfigured: 'Les lieux à visiter ne sont pas encore ouverts sur Akoste.',
    noVoice: 'Ce navigateur ne sait pas lire à voix haute : les lieux s’affichent seulement.',
    arrow: (where: string) => `Direction : ${where}`,
  },
  en: {
    title: 'Walk',
    mapBig: 'Enlarge the map',
    mapSmall: 'Shrink the map',
    minutes: (n: number) => `≈ ${n} min`,
    mapHere: 'Map around you',
    lede: 'Walk with music: Akoste tells the places you pass by; touch the record to see those around.',
    music: 'Music',
    spotify: 'Spotify',
    radio: 'FIP radio',
    radioBy: 'Radio France · live',
    radioLive: 'Live',
    radioPlay: 'Listen to FIP',
    radioPause: 'Pause FIP',
    playlist: 'Link of a Spotify playlist or album',
    load: 'Load',
    spotifyApp:
      'Your music plays in the Spotify app on your phone, even with the screen off: Akoste pauses it while it tells a place, then plays it again. Spotify asks for a Premium account.',
    spotifySignIn: 'Sign in to Spotify',
    spotifyPauses: 'Akoste pauses it while it tells a place, then plays it again.',
    spotifyPause: 'Pause Spotify',
    spotifyResume: 'Play Spotify',
    spotifySignOut: 'Sign out',
    spotifyOpen: 'Open Spotify',
    spotifyRefresh: 'Refresh',
    spotifyPlaying: (device: string) => `Playing on ${device}`,
    spotifyPaused: (device: string) => `Paused on ${device}`,
    spotifyNothing: 'Nothing is playing: start your music in the Spotify app, then come back here.',
    spotifyPremium: 'Spotify lets itself be driven only with a Premium account: choose the radio.',
    spotifyFailed: 'Spotify does not answer for now: try again in a moment.',
    spotifyRefused: 'Signing in to Spotify did not go through.',
    spotifyHint: 'Sign in to Spotify in this browser to hear whole tracks; otherwise, choose the radio.',
    start: 'Start walking',
    stop: 'Stop',
    pocket: 'Pocket mode',
    pocketHint: 'The screen stays on but black: put the phone in your pocket.',
    pocketLabel: 'Pocket mode: the screen is black and locked',
    pocketExit: 'Hold to unlock',
    skip: 'Skip',
    screen:
      'The browser follows your position only while the page is shown: the screen stays on, and pocket mode turns it black.',
    locating: 'Finding your position…',
    around: (n: number) =>
      n > 1 ? `${n} places around you.` : n === 1 ? 'One place around you.' : 'No known place around you.',
    telling: 'Now',
    next: 'Next',
    headingTo: 'Heading to',
    cancel: 'Cancel',
    away: (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`),
    follow: 'Go there',
    wayMap: (place: string) => `Map of the way on foot to ${place}`,
    waySummary: (m: string, minutes: number) => `${m} on foot · ${minutes} min`,
    wayClose: 'Close the way',
    sayTurns: 'Turns read aloud',
    wayGoogle: 'Open in Google Maps',
    wayFailed: 'The way could not be found: follow the arrow, or open Google Maps.',
    wayMapFailed: 'The map could not be loaded.',
    heard: (n: number) => (n > 1 ? `${n} places heard` : `${n} place heard`),
    walkingNow: 'Walking',
    mapHint: 'Touch the record to see them.',
    mapPick: 'Touch a place to go there.',
    mapAround: 'See the places around',
    mapClose: 'Back to the record',
    guideOf: 'This visit’s guide',
    openGuide: 'Listen to the whole guide',
    youAreAt: 'You are at',
    guideReady: (title: string) =>
      `The whole guide of ${title} is ready: touch « Listen to the whole guide » when you like.`,
    notNow: 'Not now',
    pocketGuide: 'Hold to listen to the guide',
    denied: 'Your position is not available: allow it to walk with Akoste.',
    notOpen: 'The walk mode is reserved to a few accounts for now.',
    failed: 'The places around you do not answer for now: try again in a moment.',
    notConfigured: 'Places to visit are not open on Akoste yet.',
    noVoice: 'This browser cannot read aloud: the places are only shown.',
    arrow: (where: string) => `Direction: ${where}`,
  },
};

/** FIP, Radio France's music radio (ADR 245): its public stream. */
export // The player's controls, as the guide's (ADR 239): play, stop, skip what is told, the pocket; a walker on the artwork; the way.
const PLAY = 'M7 4.5v15l12-7.5z';
const STOP = 'M6.5 6.5h11v11h-11z';
const SKIP = 'M18 5.5v13M5 6v12l9.5-6z';
const MOON = 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z';
const WALKER =
  'M13 4.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM9 21l2.5-7 2.5 2.5V21M8 12.5l2-4.5 3.5 1 2 3.5M11.5 14l-1.5-5';
const WAVES =
  'M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z';
const CLOSE = 'M6 6l12 12M18 6 6 18';
const MAP = 'M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20';
const DISC = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z';
const NOTE = 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z';
const PAUSE = 'M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z';
const OUT = 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5';
const AGAIN = 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6';
const GROW = 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5';
const SHRINK = 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5';
const ROUTE =
  'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a4 4 0 0 1 4-4h6M18 9v6a4 4 0 0 1-4 4H8';
// A speaker, with its waves when the turns are said aloud, crossed out when they are not.
const SPEAKER_ON = 'M11 5 6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14';
const SPEAKER_OFF = 'M11 5 6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6';
/** Where the walker's choice to hear the turns is kept, on the device. */
const SAY_TURNS = 'akoste.walk.sayTurns';
/** How near a turn is when it is said again, as the walker reaches it. */
const TURN_NEAR_METRES = 25;
const FIP_STREAM = 'https://icecast.radiofrance.fr/fip-hifi.aac';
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
      guide: v.guide ?? undefined,
      place: v.place ?? null,
    }));
}

/**
 * « Balade » (walk/, ADR 245): music (Spotify embedded, FIP as the fallback) while the walker walks; within 25 metres of a place not
 * heard yet, the music pauses and the device's voice tells it (a visit with a guide tells its guide's introduction), then points to
 * the nearest place not heard yet, and the music comes back. The position is followed only while the page is shown; what was heard
 * is kept on the device for the walk.
 */
export default function WalkPage() {
  const copy = COPY[lang()];
  const auth = useSignedInBackHere('../login/');
  const command = useCommand();
  // The guide offered at a visit reads and records as the trip's page does: who asks, and how its progress is sent.
  useEffect(() => {
    if (auth) useTrip.getState().setup(auth, command);
  }, [auth, command]);
  const [music, setMusic] = useState<Music>('radio');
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
  // The place the walker picked on the map to go to, until it is heard.
  const [chosen, setChosen] = useState<string | null>(null);
  const [mapBig, setMapBig] = useState(false);
  const [radioPlaying, setRadioPlaying] = useState(false);
  // The places the phone vibrated for, once each.
  const felt = useRef(new Set<string>());
  useEffect(() => {
    if (!mapBig) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setMapBig(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [mapBig]);
  const [pocket, setPocket] = useState(false);
  // The visit with a guide the walker arrived at: its whole guide offered, until it is played, set aside or another comes.
  const [offered, setOffered] = useState<WalkPlace | null>(null);
  // The offered guide told from the pocket: the music waits for its end, and no place is told over it.
  const guiding = useRef(false);
  const listenToGuide = () => {
    const play = document.querySelector<HTMLButtonElement>('.walk-offer [data-action="guide-listen"]');
    if (!play || play.getAttribute('aria-pressed') === 'true') return;
    window.speechSynthesis?.cancel();
    guiding.current = musicOn.current || music === 'radio';
    pauseMusic();
    musicOn.current = false;
    play.click();
  };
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
    if (music !== 'spotify' || connect || !spotifyBox.current) return;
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

  // The walker's own Spotify app (ADR 246), where Akoste has an application at Spotify: signed in from this page, then paused and
  // played again from it. Without one, Spotify's player is embedded.
  const connect = spotifyClient() !== null;
  const [spotifySigned, setSpotifySigned] = useState(() => connect && spotifySignedIn());
  const [spotifyState, setSpotifyState] = useState<SpotifyNow | null | undefined>(undefined);
  const [spotifyRefusal, setSpotifyRefusal] = useState<SpotifyRefusal | null>(null);
  const refused = (why: SpotifyRefusal | null) => {
    if (why === 'signedOut') setSpotifySigned(false);
    setSpotifyRefusal(why);
  };
  const readSpotify = async () => {
    const answer = await spotifyNow();
    if (typeof answer === 'string') return refused(answer);
    setSpotifyRefusal(null);
    setSpotifyState(answer);
    musicOn.current = !!answer?.playing;
  };
  useEffect(() => {
    if (!connect) return;
    void spotifyComeBack().then(back => {
      if (back === false) setSaid({ kind: 'error', text: copy.spotifyRefused });
      const signed = spotifySignedIn();
      setSpotifySigned(signed);
      if (back) setMusic('spotify');
      if (signed) void readSpotify();
    });
  }, []);
  const driveSpotify = (play: boolean) =>
    void spotifyPlay(play).then(why => {
      // Pausing what was already paused is no refusal to tell.
      if (why && (play || why !== 'failed')) refused(why);
    });

  const pauseMusic = () => {
    if (music === 'spotify' && connect) driveSpotify(false);
    else if (music === 'spotify') spotify.current?.pause();
    else radio.current?.pause();
  };
  const resumeMusic = () => {
    if (music === 'spotify' && connect) driveSpotify(true);
    else if (music === 'spotify') spotify.current?.resume();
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

  const tell = async (place: WalkPlace, heardNow: Set<string>) => {
    speaking.current = true;
    setTelling(place);
    const after = new Set(heardNow).add(place.id);
    setHeard(after);
    const wasOn = musicOn.current || music === 'radio';
    pauseMusic();
    await speak(await textOf(place));
    // At a visit with a guide, its whole guide is offered on the spot (the owner, 2 January 2027: « si on arrive sur une étape et
    // il y a un guide proposer le lancement du guide à l'arrivée sur place »).
    if (place.kind === 'visit' && place.guide && speaking.current) {
      setOffered(place);
      await speak(copy.guideReady(place.title));
    }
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

  // Each new position: ask again past 500 metres, even where nothing was found (the owner, 2 January 2027: « laisser le traçage même
  // si il y a pas de lieu. Il doit détecter les lieux aux alentours. Si il y a un proche, il peut faire une vibration »); vibrate
  // once for a place come within 150 metres; tell the place within 25 metres not heard yet.
  useEffect(() => {
    if (!walking || !at) return;
    if (asked.current && metres(asked.current, at) > ASK_AGAIN_METRES) void ask(at);
    if (!places) return;
    const near = placeNear(places, at, heard, felt.current);
    if (near) {
      felt.current.add(near.id);
      navigator.vibrate?.([200, 100, 200]);
    }
    if (speaking.current) return;
    // The guide is being told: nothing over it; once it is over, the music comes back if it played before.
    if (document.querySelector('.walk-offer .guide-mini.playing')) return;
    if (guiding.current) {
      guiding.current = false;
      resumeMusic();
      musicOn.current = true;
    }
    const place = placeToTell(places, at, heard);
    if (place) void tell(place, heard);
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
    if (music === 'spotify' && connect) driveSpotify(true);
    else if (music === 'spotify') spotify.current?.play();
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
    felt.current.clear();
    pauseMusic();
    setWalking(false);
    setPocket(false);
    setChosen(null);
    setMapBig(false);
    setMapOpen(false);
    setTelling(null);
    setOffered(null);
    if (why) setSaid({ kind: 'error', text: why });
  };
  useEffect(() => () => stop(), []);

  const skip = () => window.speechSynthesis?.cancel();
  // No next place is pointed to (the owner, 2 January 2027: « Le mode balade n'a pas besoin d'indiquer le prochain lieu. Si on clique
  // sur la carte on voit les lieux autour »): the place the walker picked on the map, until it is told, is where the way leads.
  const picked = walking && at && places && chosen ? places.find(p => p.id === chosen && !heard.has(p.id)) : undefined;
  const next =
    picked && at ? { place: picked, metres: metres(at, picked.point), bearing: bearing(at, picked.point) } : null;
  const [mapOpen, setMapOpen] = useState(false);
  const goTo = (id: string) => {
    const place = places?.find(p => p.id === id);
    if (!place || !at) return;
    setChosen(id);
    setWay({ placeId: id, route: null });
    void askWay(at, place);
    // Heading somewhere, its turns are said aloud (the owner, 2 January 2027: « Quand on est en route vers quelque chose activer
    // le son des directions »); the speaker pill still silences them. Asked from a tap, so the device lets the voice speak.
    turnSaid.current = null;
    setSayTurns(true);
    try {
      localStorage.setItem(SAY_TURNS, '1');
    } catch {
      /* a private window keeps nothing */
    }
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
  };

  // The way on foot to the next place, drawn on the page once asked for (ADR 247), followed as the walker goes: asked again when
  // they leave it, put away once the next place is another (they arrived, or it was told).
  const [way, setWay] = useState<{ placeId: string; route: WalkRoute | null; failed?: boolean } | null>(null);
  const wayAsked = useRef(0);
  const askWay = async (from: Point, place: WalkPlace) => {
    wayAsked.current = performance.now();
    const route = await routeOnFoot(from, place.point);
    setWay(current =>
      current?.placeId !== place.id
        ? current
        : route
          ? { placeId: place.id, route }
          : { ...current, failed: !current.route },
    );
  };
  useEffect(() => {
    if (!way) return;
    if (!next || next.place.id !== way.placeId) return setWay(null);
    if (at && way.route && offRoute(way.route, at) && performance.now() - wayAsked.current > 15000)
      void askWay(at, next.place);
  }, [at, next?.place.id]);
  useEffect(() => {
    if (!walking) setWay(null);
  }, [walking]);
  const wayOn = next && way?.placeId === next.place.id ? way : null;
  const turnNow = wayOn?.route && at ? nextTurn(wayOn.route, at) : null;
  useEffect(() => {
    if (!wayOn?.route) setMapBig(false);
  }, [wayOn?.route]);

  // The turns said aloud, once the walker asks for them (the owner, 2 January 2027: « Met un bouton pour avoir les consignes à
  // voix haute »), kept on the device: each turn once when it becomes the next (« Dans 80 m, tournez à gauche… »), and again as
  // the walker reaches it. Never over a place being told; the radio is turned down while a turn is said, Spotify left as it plays.
  const [sayTurns, setSayTurns] = useState(() => {
    try {
      return localStorage.getItem(SAY_TURNS) === '1';
    } catch {
      return false;
    }
  });
  const turnSaid = useRef<{ step: number; near: boolean } | null>(null);
  const sayTurn = (text: string) => {
    if (speaking.current) return;
    if (music === 'spotify' && connect && spotifySigned) return void sayOverSpotify(text);
    const volume = radio.current?.volume ?? 1;
    if (radio.current) radio.current.volume = Math.min(volume, 0.3);
    void speak(text).then(() => {
      if (radio.current) radio.current.volume = volume;
    });
  };
  // Over the walker's Spotify app, the turn is said with its volume turned down, then put back (the owner, 2 January 2027): a
  // device that does not let its volume be set plays on as it was.
  const sayOverSpotify = async (text: string) => {
    const now = await spotifyNow();
    const volume = now && typeof now !== 'string' && now.playing ? now.volume : null;
    const lowered = volume != null && volume > 30 && !(await spotifyVolume(30));
    await speak(text);
    if (lowered) void spotifyVolume(volume);
  };
  useEffect(() => {
    if (!sayTurns || !turnNow || turnNow.step.type === 'arrive') return;
    const said = turnSaid.current;
    const near = turnNow.metres <= TURN_NEAR_METRES;
    const words = turnOf(turnNow.step, lang());
    if (said?.step !== turnNow.step.index) {
      turnSaid.current = { step: turnNow.step.index, near };
      sayTurn(near ? words : `${inMetres(turnNow.metres, lang())}, ${words.charAt(0).toLowerCase()}${words.slice(1)}`);
    } else if (near && !said.near) {
      turnSaid.current = { step: said.step, near: true };
      sayTurn(words);
    }
  }, [sayTurns, turnNow?.step.index, turnNow && turnNow.metres <= TURN_NEAR_METRES]);
  useEffect(() => {
    if (!wayOn) turnSaid.current = null;
  }, [wayOn?.route]);
  const toggleSayTurns = () => {
    const on = !sayTurns;
    turnSaid.current = null;
    setSayTurns(on);
    try {
      localStorage.setItem(SAY_TURNS, on ? '1' : '0');
    } catch {
      /* a private window keeps nothing: the walker asks again next time */
    }
    if (!on) window.speechSynthesis?.cancel();
    else window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
  };
  const turn = next ? (next.bearing - (heading ?? 0) + 360) % 360 : 0;
  // The progress towards the next place: how much of the distance it was at, when first pointed to, is walked.
  const pointed = useRef<{ id: string; metres: number } | null>(null);
  if (next && pointed.current?.id !== next.place.id) pointed.current = { id: next.place.id, metres: next.metres };
  const progress =
    walking && next && pointed.current
      ? Math.max(0, Math.min(1, 1 - next.metres / Math.max(1, pointed.current.metres)))
      : 0;
  // The map only once a way is asked (the owner, 2 January 2027: « Mettre le mode carte seulement si besoin. Sinon garder le disque
  // comme avant »): the record, spinning while the walk goes, is the artwork otherwise.
  const showMap = !!(walking && at && mapOpen);

  return (
    <div class="account-col">
      {walking && pocket && (
        <Pocket
          label={copy.pocketLabel}
          exit={copy.pocketExit}
          onExit={() => setPocket(false)}
          line={
            telling
              ? {
                  label: telling.kind === 'visit' ? copy.guideOf : copy.telling,
                  title: telling.title,
                  place: telling.id,
                }
              : next
                ? { label: `${copy.next} · ${copy.away(next.metres)}`, title: next.place.title, place: next.place.id }
                : null
          }
          turn={!telling && next ? turn : null}
          way={
            !telling && turnNow
              ? {
                  metres: turnNow.step.type === 'arrive' ? null : inMetres(turnNow.metres, lang()),
                  words: turnOf(turnNow.step, lang()),
                }
              : null
          }
          guide={offered?.guide ? { label: copy.pocketGuide, onHold: listenToGuide } : null}
        />
      )}
      {/* The walk as a player, in the guide's looks (the owner, 2 January 2027: « Est-ce que l'on pourrait faire ressembler cette
          page plus à un lecteur à la Spotify ? Un peu comme la page guide »): the map as the artwork, the place told or the next
          one as the track, the distance left to it as the progress, the walk's play button between skipping and the pocket. */}
      <section
        id="walk"
        class={`walk walk-player guide-stage${walking ? ' playing' : ''}${mapBig && showMap ? ' map-big' : ''}`}
      >
        {/* No head over the player, so that its button is in sight without scrolling (the owner, 2 January 2027: « Je ne veux
            pas de scroll pour le bouton. Peux tu supprimer le balade en haut et mettre le nombre de lieux autre part ? »): the
            page's title is for screen readers, the count of places is under « Balade en cours ». */}
        <h1 class="sr-only">{copy.title}</h1>
        <Alert />
        <figure class={`guide-art walk-art${mapBig && showMap ? ' big' : ''}`}>
          {showMap && (
            <button
              type="button"
              class="guide-flip walk-art-size"
              data-action="walk-map-big"
              aria-pressed={mapBig ? 'true' : 'false'}
              aria-label={mapBig ? copy.mapSmall : copy.mapBig}
              onClick={() => setMapBig(!mapBig)}
            >
              <IconSvg path={mapBig ? SHRINK : GROW} />
            </button>
          )}
          {walking && at && (
            // The record turns over to the map of the places around, as the guide's photo turns over to its map.
            <button
              type="button"
              class="guide-flip walk-art-flip"
              data-action="walk-map"
              aria-pressed={showMap ? 'true' : 'false'}
              aria-label={showMap ? copy.mapClose : copy.mapAround}
              onClick={() => setMapOpen(!showMap)}
            >
              <IconSvg path={showMap ? DISC : MAP} />
            </button>
          )}
          {showMap && at ? (
            <WalkRouteMap
              route={wayOn?.route ?? null}
              at={at}
              to={next?.place.point ?? null}
              places={(places ?? [])
                .filter(p => p.id !== next?.place.id)
                .map(p => ({ id: p.id, title: p.title, point: p.point, heard: heard.has(p.id) }))}
              onPick={goTo}
              label={next ? copy.wayMap(next.place.title) : copy.mapHere}
              failed={copy.wayMapFailed}
            />
          ) : (
            <div
              class="guide-art-plain"
              aria-hidden="true"
              onClick={walking && at ? () => setMapOpen(true) : undefined}
            >
              <span class="guide-disc">
                <span>
                  <IconSvg path={WALKER} />
                </span>
              </span>
            </div>
          )}
        </figure>
        <div class="guide-track walk-now" aria-live="polite">
          {!walking ? (
            <>
              <h2>{copy.title}</h2>
              <p class="guide-artist">{copy.lede}</p>
            </>
          ) : !at || !places ? (
            <>
              <h2>{copy.title}</h2>
              <p class="guide-artist">{copy.locating}</p>
            </>
          ) : telling ? (
            <div class="walk-telling" data-place={telling.id}>
              <p class="walk-kicker">{telling.kind === 'visit' ? copy.guideOf : copy.telling}</p>
              <h2>{telling.title}</h2>
            </div>
          ) : next ? (
            // The next place is where the walker goes, not what plays (the owner, 2 January 2027: « Le temple Diane en titre ici
            // est trompeur »): said so above its name.
            // Where the walk leads, with the arrow on the right (the owner, 2 January 2027: « met la flèche à droite »); its
            // distance once, under the progress (the owner: « La distance est là 2 fois »).
            <div class="walk-next" data-place={next.place.id}>
              <div>
                <p class="walk-kicker">{copy.headingTo}</p>
                <h2>{next.place.title}</h2>
              </div>
              <span
                class="walk-arrow"
                role="img"
                aria-label={copy.arrow(sayNext(next, heading, lang()))}
                style={{ transform: `rotate(${Math.round(turn)}deg)` }}
              >
                ↑
              </span>
            </div>
          ) : (
            <>
              <h2>{copy.walkingNow}</h2>
              <p class="guide-artist walk-around">
                <span class="walk-count">
                  {copy.around(places.length).replace(/\.$/, '')} · {copy.heard(heard.size)}
                </span>
                {showMap ? copy.mapPick : copy.mapHint}
              </p>
            </>
          )}
        </div>
        <div class="guide-scrub" aria-hidden="true">
          <i style={{ width: `${progress * 100}%` }} />
          <em style={{ left: `${progress * 100}%` }} />
        </div>
        <div class="guide-times" aria-hidden="true">
          <span>{walking && next ? copy.away(next.metres) : ''}</span>
          <span>{walking && next ? copy.minutes(Math.max(1, Math.round(next.metres / 80))) : ''}</span>
        </div>
        <div class="guide-controls">
          <span class="guide-skip walk-controls-room" aria-hidden="true" />
          {walking ? (
            <button
              type="button"
              class="guide-play"
              aria-label={copy.stop}
              data-action="walk-stop"
              onClick={() => stop()}
            >
              <IconSvg path={STOP} />
            </button>
          ) : (
            <button
              type="button"
              class="guide-play"
              aria-label={copy.start}
              data-action="walk-start"
              onClick={() => void start()}
            >
              <IconSvg path={PLAY} />
            </button>
          )}
          <button
            type="button"
            class="guide-skip"
            aria-label={copy.skip}
            data-action="walk-skip"
            disabled={!telling}
            onClick={skip}
          >
            <IconSvg path={SKIP} />
          </button>
        </div>
        {walking && (
          <div class="guide-auto-row walk-chips">
            {next && at && (
              <>
                <button
                  type="button"
                  class="guide-auto"
                  data-action={wayOn ? 'walk-way-close' : 'walk-follow'}
                  onClick={() => {
                    if (wayOn) {
                      setWay(null);
                      return setChosen(null);
                    }
                    goTo(next.place.id);
                  }}
                >
                  {/* Where the walk leads is given up here, among the pills (the owner, 2 January 2027: « Possibilité d'annuler les
                      en route », then « le annulé est mal placé » beside the distance). */}
                  <IconSvg path={wayOn ? CLOSE : ROUTE} />
                  {wayOn ? copy.cancel : copy.follow}
                </button>
                {wayOn?.route && (
                  <button
                    type="button"
                    class={`guide-auto${sayTurns ? ' on' : ''}`}
                    data-action="walk-say-turns"
                    aria-label={copy.sayTurns}
                    title={copy.sayTurns}
                    aria-pressed={sayTurns ? 'true' : 'false'}
                    onClick={toggleSayTurns}
                  >
                    <IconSvg path={sayTurns ? SPEAKER_ON : SPEAKER_OFF} />
                  </button>
                )}
              </>
            )}
            {/* The pocket, a mode rather than a control of what plays: a pill named, beside the way's (the owner, 2 January 2027:
                « Le mode avec la lune est mal placé »). */}
            <button type="button" class="guide-auto" data-action="walk-pocket" onClick={() => setPocket(true)}>
              <IconSvg path={MOON} />
              {copy.pocket}
            </button>
          </div>
        )}
        <p class="muted walk-hint">{walking ? copy.pocketHint : copy.screen}</p>
        {walking && next && at && wayOn && (
          <div class="guide-card walk-way" data-way={wayOn.route ? 'drawn' : wayOn.failed ? 'failed' : 'asked'}>
            {wayOn.route ? (
              <>
                <p class="walk-way-turn">
                  {turnNow && (
                    <>
                      {turnNow.step.type !== 'arrive' && <strong>{inMetres(turnNow.metres, lang())}</strong>}
                      <span>{turnOf(turnNow.step, lang())}</span>
                    </>
                  )}
                </p>
                <p class="muted walk-way-sum">
                  {copy.waySummary(copy.away(wayOn.route.metres), Math.max(1, Math.round(wayOn.route.seconds / 60)))}
                </p>
              </>
            ) : wayOn.failed ? (
              <p class="muted">{copy.wayFailed}</p>
            ) : null}
            <a
              class="link-btn"
              target="_blank"
              rel="noopener"
              data-action="walk-google"
              // On foot, in the phone's maps app, as Akoste's other directions: the fallback of the way drawn here.
              href={`https://www.google.com/maps/dir/?api=1&origin=${at.lat},${at.lng}&destination=${next.place.point.lat},${next.place.point.lng}&travelmode=walking`}
            >
              {copy.wayGoogle}
            </a>
          </div>
        )}
        {walking && offered?.guide && offered.tripId && (
          <div
            class="guide-card walk-offer"
            data-place={offered.id}
            onClickCapture={e => {
              // The guide played: the music and the telling step aside for it.
              if ((e.target as Element).closest('[data-action="guide-start"]')) {
                window.speechSynthesis?.cancel();
                pauseMusic();
                musicOn.current = false;
              }
            }}
          >
            <p class="walk-offer-head">
              <span class="walk-label">{copy.youAreAt}</span>
              <strong>{offered.title}</strong>
            </p>
            <p class="walk-label">{copy.openGuide}</p>
            <VisitGuidePlayer
              straight={pocket}
              tripId={offered.tripId}
              visitId={offered.id.replace(/^visit:/, '')}
              summary={offered.guide}
              place={offered.place}
            />
            <button type="button" class="link-btn" data-action="walk-offer-dismiss" onClick={() => setOffered(null)}>
              {copy.notNow}
            </button>
          </div>
        )}
        <div class="guide-card walk-music">
          <div class="walk-switch" role="group" aria-label={copy.music}>
            {(['radio', 'spotify'] as const).map(each => (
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
          {music === 'spotify' && connect ? (
            <div class="walk-spotify-app" data-spotify={spotifySigned ? 'signed' : 'out'}>
              {!spotifySigned ? (
                <>
                  <p class="muted walk-hint">{copy.spotifyApp}</p>
                  <button
                    type="button"
                    class="pill-btn primary"
                    data-action="spotify-sign-in"
                    onClick={() => void spotifySignIn()}
                  >
                    {copy.spotifySignIn}
                  </button>
                </>
              ) : (
                <>
                  {/* What plays in the walker's Spotify app, as the guide's mini player (the owner, 2 January 2027: « Peux tu
                      améliorer cette vue »): a cover, the track, the device, and a play button that drives the app. */}
                  <div class={`walk-spotify-card${spotifyState?.playing ? ' playing' : ''}`}>
                    <span class="walk-spotify-cover" aria-hidden="true">
                      <IconSvg path={NOTE} />
                    </span>
                    <p class="walk-spotify-now" aria-live="polite">
                      {spotifyRefusal === 'premium' ? (
                        copy.spotifyPremium
                      ) : spotifyRefusal === 'failed' ? (
                        copy.spotifyFailed
                      ) : spotifyState?.device ? (
                        <>
                          <strong>{spotifyState.track ?? copy.spotify}</strong>
                          <span class="walk-label">
                            {spotifyState.playing
                              ? copy.spotifyPlaying(spotifyState.device)
                              : copy.spotifyPaused(spotifyState.device)}
                          </span>
                        </>
                      ) : spotifyState === undefined ? null : (
                        copy.spotifyNothing
                      )}
                    </p>
                    {spotifyState?.device && !spotifyRefusal && (
                      <button
                        type="button"
                        class="walk-spotify-play"
                        data-action="spotify-play"
                        aria-label={spotifyState.playing ? copy.spotifyPause : copy.spotifyResume}
                        aria-pressed={spotifyState.playing ? 'true' : 'false'}
                        onClick={() => {
                          const play = !spotifyState.playing;
                          musicOn.current = play;
                          setSpotifyState({ ...spotifyState, playing: play });
                          driveSpotify(play);
                        }}
                      >
                        <IconSvg path={spotifyState.playing ? PAUSE : PLAY} />
                      </button>
                    )}
                  </div>
                  <p class="muted walk-hint">{copy.spotifyPauses}</p>
                  <div class="walk-spotify-acts">
                    <a class="guide-auto" href="https://open.spotify.com/" target="_blank" rel="noopener">
                      <IconSvg path={OUT} />
                      {copy.spotifyOpen}
                    </a>
                    <button
                      type="button"
                      class="guide-auto"
                      data-action="spotify-refresh"
                      onClick={() => void readSpotify()}
                    >
                      <IconSvg path={AGAIN} />
                      {copy.spotifyRefresh}
                    </button>
                    <button
                      type="button"
                      class="link-btn"
                      data-action="spotify-sign-out"
                      onClick={() => {
                        spotifySignOut();
                        setSpotifySigned(false);
                        setSpotifyState(undefined);
                      }}
                    >
                      {copy.spotifySignOut}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : music === 'spotify' ? (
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
            // The radio as the Spotify app shows (the owner, 2 January 2027: « Peux tu faire de la même manière le lecteur de fip que
            // pour Spotify ? »): a cover, the station, and the round play button; the stream itself plays unseen.
            <>
              <div class={`walk-spotify-card walk-radio-card${radioPlaying ? ' playing' : ''}`}>
                <span class="walk-spotify-cover" aria-hidden="true">
                  <IconSvg path={WAVES} />
                </span>
                <p class="walk-spotify-now">
                  <strong>FIP</strong>
                  <span class="walk-label">{radioPlaying ? copy.radioLive : copy.radioBy}</span>
                </p>
                <button
                  type="button"
                  class="walk-spotify-play"
                  data-action="radio-play"
                  aria-label={radioPlaying ? copy.radioPause : copy.radioPlay}
                  aria-pressed={radioPlaying ? 'true' : 'false'}
                  onClick={() => {
                    if (radioPlaying) radio.current?.pause();
                    else void radio.current?.play().catch(() => undefined);
                  }}
                >
                  <IconSvg path={radioPlaying ? PAUSE : PLAY} />
                </button>
              </div>
              <audio
                ref={radio}
                src={FIP_STREAM}
                preload="none"
                class="walk-radio"
                onPlay={() => setRadioPlaying(true)}
                onPause={() => setRadioPlaying(false)}
              />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

/** How long the finger stays on the pocket screen to unlock it: long enough that a pocket never does it. */
export const POCKET_HOLD_MS = 800;

/**
 * The pocket mode (ADR 245): the walk goes on under a black screen — black pixels are off on most phones' screens — that shows
 * only, dimly, the place told or the next one and its arrow, and takes no tap: a finger held on it for a moment unlocks it, and a
 * keyboard's key does at once (a pocket presses no key).
 */
function Pocket(props: {
  label: string;
  exit: string;
  onExit: () => void;
  line: { label: string; title: string; place: string } | null;
  turn: number | null;
  /** The next turn of the way, when one is drawn: shown in the pocket instead of the arrow (the owner, 2 January 2027). */
  way?: { metres: string | null; words: string } | null;
  /** The guide offered at the visit the walker is at: held, it is told from the pocket (the owner, 2 January 2027). */
  guide?: { label: string; onHold: () => void } | null;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    document.documentElement.classList.add('walk-pocketed');
    // The phone's bars black too, above and below the page (the owner, 2 January 2027: « mettre le haut et le bas noir »).
    const bars = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const was = bars.map(m => m.content);
    bars.forEach(m => (m.content = '#000000'));
    return () => {
      document.documentElement.classList.remove('walk-pocketed');
      bars.forEach((m, i) => (m.content = was[i]));
    };
  }, []);
  return (
    <div
      class="walk-pocket"
      role="dialog"
      aria-modal="true"
      aria-label={props.label}
      onContextMenu={e => e.preventDefault()}
    >
      {props.line && (
        <div class="walk-pocket-line" data-place={props.line.place}>
          {props.way ? (
            <span class="walk-pocket-way">
              {props.way.metres && <strong>{props.way.metres}</strong>}
              <span>{props.way.words}</span>
            </span>
          ) : (
            props.turn != null && (
              <span
                class="walk-pocket-arrow"
                aria-hidden="true"
                style={{ transform: `rotate(${Math.round(props.turn)}deg)` }}
              >
                ↑
              </span>
            )
          )}
          <span class="walk-pocket-label">{props.line.label}</span>
          <strong>{props.line.title}</strong>
        </div>
      )}
      <div class="walk-pocket-acts">
        {props.guide && (
          <HoldButton class="walk-pocket-exit walk-pocket-guide" action="walk-pocket-guide" onHold={props.guide.onHold}>
            {props.guide.label}
          </HoldButton>
        )}
        <HoldButton buttonRef={button} class="walk-pocket-exit" action="walk-unpocket" onHold={props.onExit}>
          {props.exit}
        </HoldButton>
      </div>
    </div>
  );
}

/** A button of the pocket: a finger held on it a moment does it, a tap does nothing, a keyboard's key does it at once. */
function HoldButton(props: {
  class: string;
  action: string;
  onHold: () => void;
  buttonRef?: { current: HTMLButtonElement | null };
  children: string;
}) {
  const hold = useRef<number | null>(null);
  const release = () => {
    if (hold.current != null) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => release, []);
  return (
    <button
      ref={props.buttonRef}
      type="button"
      class={props.class}
      data-action={props.action}
      onPointerDown={() => {
        release();
        hold.current = window.setTimeout(props.onHold, POCKET_HOLD_MS);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={e => {
        // A click with no pointer behind it is a keyboard's (detail 0): it does it at once.
        if (e.detail === 0) props.onHold();
      }}
    >
      {props.children}
    </button>
  );
}
