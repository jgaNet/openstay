import { useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { lang } from '@web/lib/akoste';
import { S } from '@web/lib/akoste';
import { TileMap } from '@web/components/molecules/TileMap';
import { onDoubleTap } from '@web/lib/doubleTap';
import { phrasing } from '@web/lib/narration';
import {
  located,
  type Place,
  type SharedGuideCard,
  type Visit,
  type VisitGuide,
  type VisitGuideSummary,
} from '@web/lib/trip';
import { useTrip } from '@web/stores/trip';
import { useTravellerToday } from '@web/stores/travellerToday';

/** A spark: made by an assistant. */
const SPARK =
  'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z';
const PLAY = 'M7 4.5v15l12-7.5z';
const PAUSE = 'M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z';
/** Skip back and forward, a player's. */
const PREV = 'M6 5.5v13M19 6v12l-9.5-6z';
const NEXT = 'M18 5.5v13M5 6v12l9.5-6z';
const CROSS = 'M6 6l12 12M18 6 6 18';
const CHECK = 'm5 12.5 4.5 4.5L19 7.5';
const CLOSE = 'M6 6l12 12M18 6L6 18';
const MAP = 'M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20';
const PHOTO = 'M4 6h16v12H4zM4 15l4.5-4.5 4 4 2.5-2.5L20 17M15.5 9.5h.01';

const COPY = {
  fr: {
    read: 'Guide',
    create: 'Créer le guide de la visite',
    close: 'Fermer',
    stepOf: (n: number, of: number) => `Étape ${n} sur ${of}`,
    prev: 'Étape précédente',
    next: 'Étape suivante',
    listen: 'Écouter',
    pause: 'Pause',
    sources: (n: number) => `${n} source${n > 1 ? 's' : ''} vérifiée${n > 1 ? 's' : ''}`,
    readAll: 'Lire tout',
    stepDone: 'Étape terminée',
    stepIsDone: 'Étape terminée',
    auto: 'Lecture automatique',
    miniStep: (n: number, of: number) => `Étape ${n}/${of}`,
    miniDone: (done: number) => `${done} terminée${done > 1 ? 's' : ''}`,
    story: 'Le récit',
    queue: 'À suivre',
    startGuide: 'Commencer le guide',
    resumeGuide: 'Reprendre le guide',
    kicker: 'Guide de visite',
    steps: 'Les étapes',
    voice: 'Voix',
    voiceAkoste: 'Voix d’Akoste',
    stepMap: (title: string) => `Carte : ${title}`,
    showMap: 'Voir la carte',
    showPhoto: 'Voir la photo',
    zoomIn: 'Rapprocher la carte',
    zoomOut: 'Éloigner la carte',
    doneOf: (done: number, all: number) => `${done} sur ${all} terminées`,
    again: 'Recommencer',
    less: 'Réduire',
    askTitle: (title: string) => `Créer le guide de «\u00a0${title}\u00a0»`,
    askWhat:
      'Votre assistant prépare les étapes de la visite, avec leur histoire et ce qu’il faut voir ou savoir, chaque fait vérifié dans des sources qu’il cite. Le guide arrive ici, à lire ou à écouter sur place.',
    askNeeds: 'Il faut avoir connecté Akoste à votre assistant.',
    openIn: (name: string) => `Préparer avec ${name}`,
    copyAsk: 'Copier la demande',
    see: 'À voir',
    know: 'À savoir',
    copied: 'Demande copiée',
    ready: 'Le guide est prêt ? Actualiser',
    remake: 'Refaire le guide de la visite',
    ahead: (steps: number, minutes: number) => `Guide prêt · ${steps} étapes · ${minutes} min`,
    sharedTitle: 'Déjà écrits par des voyageurs',
    sharedBy: (name: string | null) => (name ? `par ${name}` : 'par un voyageur'),
    sharedSteps: (n: number, minutes: number) => `${n} étapes · ${minutes} min`,
    take: 'Prendre',
    orAsk: 'Ou faites écrire le vôtre :',
    noRating: 'Pas encore noté',
    ratings: (n: number) => `${n} avis`,
    rateIt: 'Notez ce guide',
    star: (n: number) => `${n} étoile${n > 1 ? 's' : ''}`,
    leave: 'Quitter ce guide',
    share: 'Partager avec les voyageurs',
    unshare: 'Ne plus partager',
    sharedNote: 'Proposé aux voyageurs qui gardent ce lieu, avec votre prénom.',
    entryPrompt: (v: Pick<Visit, 'id' | 'title' | 'day' | 'time' | 'place'>) =>
      [
        `Avec Akoste, prépare le guide de visite de « ${v.title} »${v.place?.name ? ` (${v.place.name})` : ''}, le ${v.day}${v.time ? ` à ${v.time}` : ''}, de mon agenda (entryId ${v.id}).`,
        'Suis le skill trip-guide d’Akoste : des étapes dans l’ordre de la visite, chacune avec son histoire, ce qu’il faut voir et ce qu’il faut savoir, en français, à lire ou à écouter sur place.',
        'Vérifie chaque fait dans des sources fiables que tu cites (site officiel, monument, office de tourisme, encyclopédie), n’invente rien, puis montre-moi le guide avant de l’enregistrer.',
        'Sans le skill, lis get_akoste_guide (sujet guides), et enregistre le guide avec save_calendar_entry_guide.',
      ].join('\n'),
    prompt: (v: Pick<Visit, 'id' | 'title' | 'day' | 'time' | 'place'>, trip: { id: string; name: string }) =>
      [
        `Avec Akoste, prépare le guide de visite de « ${v.title} »${v.place?.name ? ` (${v.place.name})` : ''}, le ${v.day}${v.time ? ` à ${v.time}` : ''}, de mon voyage « ${trip.name} » (tripId ${trip.id}, visitId ${v.id}).`,
        'Suis le skill trip-guide d’Akoste : des étapes dans l’ordre de la visite, chacune avec son histoire, ce qu’il faut voir et ce qu’il faut savoir, en français, à lire ou à écouter sur place.',
        'Vérifie chaque fait dans des sources fiables que tu cites (site officiel, monument, office de tourisme, encyclopédie), n’invente rien, puis montre-moi le guide avant de l’enregistrer sur la visite.',
        'Sans le skill, lis get_akoste_guide (sujet guides), et enregistre le guide avec save_trip_visit_guide, jamais dans la note.',
      ].join('\n'),
  },
  en: {
    read: 'Guide',
    see: 'To see',
    know: 'To know',
    create: 'Create the guide to the visit',
    close: 'Close',
    stepOf: (n: number, of: number) => `Step ${n} of ${of}`,
    prev: 'Previous step',
    next: 'Next step',
    listen: 'Listen',
    pause: 'Pause',
    sources: (n: number) => `${n} checked source${n > 1 ? 's' : ''}`,
    readAll: 'Read all',
    stepDone: 'Step done',
    stepIsDone: 'Step done',
    auto: 'Autoplay',
    miniStep: (n: number, of: number) => `Step ${n}/${of}`,
    miniDone: (done: number) => `${done} done`,
    story: 'The story',
    queue: 'Up next',
    startGuide: 'Start the guide',
    resumeGuide: 'Resume the guide',
    kicker: 'Visit guide',
    steps: 'The steps',
    voice: 'Voice',
    voiceAkoste: 'Akoste’s voice',
    stepMap: (title: string) => `Map: ${title}`,
    showMap: 'Show the map',
    showPhoto: 'Show the photo',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    doneOf: (done: number, all: number) => `${done} of ${all} done`,
    again: 'Start over',
    less: 'Show less',
    askTitle: (title: string) => `Create the guide to “${title}”`,
    askWhat:
      'Your assistant prepares the steps of the visit, with their history and what to see or know, each fact checked in sources it names. The guide comes back here, to read or to listen to on the spot.',
    askNeeds: 'Akoste must be connected to your assistant.',
    openIn: (name: string) => `Prepare with ${name}`,
    copyAsk: 'Copy the request',
    copied: 'Request copied',
    ready: 'Is the guide ready? Refresh',
    remake: 'Make the guide to the visit again',
    ahead: (steps: number, minutes: number) => `Guide ready · ${steps} steps · ${minutes} min`,
    sharedTitle: 'Already written by travellers',
    sharedBy: (name: string | null) => (name ? `by ${name}` : 'by a traveller'),
    sharedSteps: (n: number, minutes: number) => `${n} steps · ${minutes} min`,
    take: 'Take',
    orAsk: 'Or have your own written:',
    noRating: 'Not rated yet',
    ratings: (n: number) => `${n} rating${n > 1 ? 's' : ''}`,
    rateIt: 'Rate this guide',
    star: (n: number) => `${n} star${n > 1 ? 's' : ''}`,
    leave: 'Leave this guide',
    share: 'Share with travellers',
    unshare: 'Stop sharing',
    sharedNote: 'Offered to the travellers who keep this place, with your first name.',
    entryPrompt: (v: Pick<Visit, 'id' | 'title' | 'day' | 'time' | 'place'>) =>
      [
        `With Akoste, prepare the guide to the visit “${v.title}”${v.place?.name ? ` (${v.place.name})` : ''}, on ${v.day}${v.time ? ` at ${v.time}` : ''}, from my calendar (entryId ${v.id}).`,
        'Follow Akoste’s trip-guide skill: steps in the order of the visit, each with its history, what to see and what to know, in English, to read or listen to on the spot.',
        'Check every fact in reliable sources you name (the official site, the monument, the tourist office, an encyclopaedia), invent nothing, then show me the guide before you save it.',
        'Without the skill, read get_akoste_guide (topic guides), and save the guide with save_calendar_entry_guide.',
      ].join('\n'),
    prompt: (v: Pick<Visit, 'id' | 'title' | 'day' | 'time' | 'place'>, trip: { id: string; name: string }) =>
      [
        `With Akoste, prepare the guide to the visit “${v.title}”${v.place?.name ? ` (${v.place.name})` : ''}, on ${v.day}${v.time ? ` at ${v.time}` : ''}, of my trip “${trip.name}” (tripId ${trip.id}, visitId ${v.id}).`,
        'Follow Akoste’s trip-guide skill: steps in the order of the visit, each with its history, what to see and what to know, in English, to read or listen to on the spot.',
        'Check every fact in reliable sources you name (the official site, the monument, the tourist office, an encyclopaedia), invent nothing, then show me the guide before you save it on the visit.',
        'Without the skill, read get_akoste_guide (topic guides), and save the guide with save_trip_visit_guide, never in the note.',
      ].join('\n'),
  },
};

/** Where the request is opened, already written: each assistant's new conversation, which takes it in its address. */
export const assistants = (prompt: string) => [
  { name: 'Claude', href: `https://claude.ai/new?q=${encodeURIComponent(prompt)}` },
  { name: 'ChatGPT', href: `https://chatgpt.com/?q=${encodeURIComponent(prompt)}` },
];

/** The words of a visit's round button that asks its guide of an assistant: to create it, or to make it again. */
export const guideActLabel = (guided: boolean) => (guided ? COPY[lang()].remake : COPY[lang()].create);

/** A spark, the round button that asks an assistant for a visit's guide. */
export const GUIDE_SPARK = SPARK;

/** The guides read so far, by id and version: a bubble opened again does not read its guide again. */
const read = new Map<string, VisitGuide>();

/** Where a guide is read: a visit of a trip, or, with no trip, an entry of the reader's own calendar (ADR 243). */
const guidePath = (tripId: string | null, visitId: string) =>
  tripId
    ? `/trips/${encodeURIComponent(tripId)}/visits/${encodeURIComponent(visitId)}/guide`
    : `/agenda/entries/${encodeURIComponent(visitId)}/guide`;

/** Who asks, and how a command is sent: the trip's, or « Aujourd'hui »'s when no trip is open there. */
const access = () => {
  const trip = useTrip.getState();
  if (trip.auth && trip.command) return { auth: trip.auth, command: trip.command };
  const today = useTravellerToday.getState();
  return { auth: today.auth, command: today.command };
};

/** How often a guide whose sounds are still being made is asked again (ADR 241). */
const VOICING_EVERY_MS = 20_000;

/**
 * A visit's guide in the bubble the visit opens on « Aujourd'hui »: its player (ADR 238). The trip says only that there is one; the
 * guide itself is read when the bubble opens, once per version.
 */
export function VisitGuidePlayer({
  tripId,
  visitId,
  summary,
  place,
  straight = false,
}: {
  /** Null for the guide of an entry of the reader's own calendar (ADR 243), `visitId` the entry's id. */
  tripId: string | null;
  visitId: string;
  summary: VisitGuideSummary;
  /** The visit's place: the map of a step without a point of its own shows it. */
  place?: Place | null;
  /** Its steps told one after the other whatever the reader's autoplay, as a walk's pocket mode asks (ADR 245). */
  straight?: boolean;
}) {
  const key = `${summary.guideId}@${summary.version}`;
  const [guide, setGuide] = useState<VisitGuide | null>(read.get(key) ?? null);
  useEffect(() => {
    if (read.has(key)) return setGuide(read.get(key)!);
    let live = true;
    void S()
      .call<VisitGuide>(guidePath(tripId, visitId), { auth: access().auth })
      .then(({ status, data }) => {
        if (status !== 200 || !data) return;
        read.set(key, data);
        if (live) setGuide(data);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key]);
  const path = guidePath(tripId, visitId);
  // While Akoste's voice still owes a step its sound (ADR 241), the guide is asked again, now and then and at once when a push comes
  // (the site's worker passes it on): its sounds arrive, and the voice picker offers Akoste's voice, without the page loaded again.
  const voicing = guide?.voicing === true;
  useEffect(() => {
    if (!voicing) return;
    let live = true;
    const refresh = async () => {
      if (document.hidden) return;
      const { status, data } = await S()
        .call<VisitGuide>(path, { auth: access().auth })
        .catch(() => ({ status: 0, data: null }));
      if (!live || status !== 200 || !data) return;
      read.set(key, data);
      setGuide(data);
    };
    const timer = setInterval(() => void refresh(), VOICING_EVERY_MS);
    const pushed = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === 'akoste-push') void refresh();
    };
    navigator.serviceWorker?.addEventListener('message', pushed);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      live = false;
      clearInterval(timer);
      navigator.serviceWorker?.removeEventListener('message', pushed);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [voicing, key]);
  // A step finished or the walk started over (ADR 239): the reader's own progress, read again as the server keeps it.
  const [full, setFull] = useState(false);
  const act = async (what: 'start' | 'complete-step' | 'reset', stepId?: string) => {
    const { command, auth } = access();
    if (!command) return;
    const answered = await command(`${path}/${what}`, { method: 'POST', body: stepId ? { stepId } : {}, auth });
    if (!answered) return;
    const { status, data } = await S().call<VisitGuide>(path, { auth });
    if (status !== 200 || !data) return;
    read.set(key, data);
    setGuide(data);
  };
  // Shared with the travellers who keep the same card, taken from one, rated, left (ADR 242): the trip is read again after each.
  const shareAct = async (what: 'share' | 'unshare' | 'leave' | 'rate', stars?: number) => {
    const { command, auth } = useTrip.getState();
    if (!command) return;
    const answered = await command(`${path}/${what}`, { method: 'POST', body: stars ? { stars } : {}, auth });
    if (!answered) return;
    if (what === 'leave') return void useTrip.getState().reread(null);
    const { status, data } = await S().call<VisitGuide>(path, { auth });
    if (status !== 200 || !data) return;
    read.set(key, data);
    setGuide(data);
  };
  if (!guide?.steps.length) return null;
  const done = (stepId: string) => void act('complete-step', stepId);
  const again = () => void act('reset');
  return (
    <>
      <VisitGuideReader
        guide={guide}
        place={place}
        straight={straight}
        onStart={() => {
          setFull(true);
          void act('start');
        }}
        onDone={done}
      />
      <GuideShareBar guide={guide} act={(what, stars) => void shareAct(what, stars)} />
      {full && (
        <VisitGuideFull title={guide.title} onClose={() => setFull(false)}>
          <VisitGuideReader guide={guide} place={place} full onDone={done} onAgain={again} />
        </VisitGuideFull>
      )}
    </>
  );
}

/** How close a step's map opens, and how close or far it can be brought: a building, down to the town around it. */
const MAP_ZOOM = { start: 18, closest: 19, farthest: 13 };

/**
 * A step's map (the owner, 31 December 2026): it opens close on the building, since a phone shows it smaller than drawn, and
 * « + » and « − » bring it closer or show the streets around.
 */
function GuideMap({ title, n, point }: { title: string; n: number; point: { lat: number; lng: number } }) {
  const T = COPY[lang()];
  const [zoom, setZoom] = useState(MAP_ZOOM.start);
  return (
    <>
      <TileMap
        tiles={GUIDE_TILES}
        label={T.stepMap(title)}
        zoom={zoom}
        points={[{ n, label: title, kind: 'culture', lat: point.lat, lng: point.lng }]}
      />
      <div class="visit-guide-zoom" data-zoom={zoom}>
        <button
          type="button"
          aria-label={T.zoomIn}
          disabled={zoom >= MAP_ZOOM.closest}
          data-action="map-zoom-in"
          onClick={() => setZoom(z => Math.min(MAP_ZOOM.closest, z + 1))}
        >
          +
        </button>
        <button
          type="button"
          aria-label={T.zoomOut}
          disabled={zoom <= MAP_ZOOM.farthest}
          data-action="map-zoom-out"
          onClick={() => setZoom(z => Math.max(MAP_ZOOM.farthest, z - 1))}
        >
          −
        </button>
      </div>
    </>
  );
}

/**
 * The guide of a visit of a day to come, as one line (the owner, 31 December 2026): it says the guide is ready without making the
 * day longer on a phone; touched, the guide is read and opens on the whole screen.
 */
export function VisitGuideAhead({
  tripId,
  visitId,
  summary,
  place,
}: {
  tripId: string | null;
  visitId: string;
  summary: VisitGuideSummary;
  place?: Place | null;
}) {
  const T = COPY[lang()];
  const key = `${summary.guideId}@${summary.version}`;
  const [guide, setGuide] = useState<VisitGuide | null>(null);
  const open = async () => {
    const kept = read.get(key);
    if (kept) return setGuide(kept);
    const { status, data } = await S()
      .call<VisitGuide>(guidePath(tripId, visitId), { auth: access().auth })
      .catch(() => ({ status: 0, data: null }));
    if (status !== 200 || !data) return;
    read.set(key, data);
    setGuide(data);
  };
  return (
    <>
      <button type="button" class="visit-guide-ahead" data-guide-ahead onClick={() => void open()}>
        <IconSvg path={SPARK} />
        {T.ahead(summary.steps, summary.minutes)}
      </button>
      {guide && (
        <VisitGuideFull title={guide.title} onClose={() => setGuide(null)}>
          <VisitGuideReader guide={guide} place={place} full />
        </VisitGuideFull>
      )}
    </>
  );
}

/** A guide's rating as a line: its average in stars and how many rated it. */
function RatingLine({ rating }: { rating?: { average: number | null; count: number } }) {
  const T = COPY[lang()];
  if (!rating?.count || rating.average === null) return <span class="muted">{T.noRating}</span>;
  return (
    <span data-rating>
      ★ {rating.average.toLocaleString(lang(), { maximumFractionDigits: 1 })} · {T.ratings(rating.count)}
    </span>
  );
}

/**
 * Under the player, one line (ADR 242): a guide taken says who wrote it, takes the reader's stars and can be left; the trip's own,
 * written by the reader of a visit kept from a card, can be shared with the travellers who keep the same card, or no longer.
 */
function GuideShareBar({
  guide,
  act,
}: {
  guide: VisitGuide;
  act: (what: 'share' | 'unshare' | 'leave' | 'rate', stars?: number) => void;
}) {
  const T = COPY[lang()];
  if (guide.taken) {
    return (
      <div class="visit-guide-share" data-guide-taken>
        <p>
          {T.sharedBy(guide.author ?? null)} · <RatingLine rating={guide.rating} />
        </p>
        <div class="visit-guide-stars" role="group" aria-label={T.rateIt}>
          {[1, 2, 3, 4, 5].map(n => (
            <button
              key={n}
              type="button"
              class={`visit-guide-star${(guide.myStars ?? 0) >= n ? ' on' : ''}`}
              aria-label={T.star(n)}
              aria-pressed={guide.myStars === n}
              data-stars={n}
              onClick={() => act('rate', n)}
            >
              ★
            </button>
          ))}
        </div>
        <button type="button" class="link-btn" data-action="guide-leave" onClick={() => act('leave')}>
          {T.leave}
        </button>
      </div>
    );
  }
  if (!guide.mayShare) return null;
  return (
    <div class="visit-guide-share" data-guide-own>
      {guide.shared && (
        <p class="muted">
          {T.sharedNote} <RatingLine rating={guide.rating} />
        </p>
      )}
      <button
        type="button"
        class="link-btn"
        data-action={guide.shared ? 'guide-unshare' : 'guide-share'}
        onClick={() => act(guide.shared ? 'unshare' : 'share')}
      >
        {guide.shared ? T.unshare : T.share}
      </button>
    </div>
  );
}

/**
 * The guides other travellers wrote of the card a visit was kept from, and shared (ADR 242), the best rated first: one is taken,
 * and the visit follows it. None, nothing shows.
 */
function SharedGuides({ visit, trip }: { visit: Visit; trip: { id: string } }) {
  const T = COPY[lang()];
  const [offered, setOffered] = useState<SharedGuideCard[]>([]);
  const [busy, setBusy] = useState(false);
  const path = `/trips/${encodeURIComponent(trip.id)}/visits/${encodeURIComponent(visit.id)}`;
  useEffect(() => {
    if (!visit.sourceId || visit.guide) return;
    let live = true;
    void S()
      .call<SharedGuideCard[]>(`${path}/shared-guides`, { auth: useTrip.getState().auth })
      .then(({ status, data }) => live && status === 200 && Array.isArray(data) && setOffered(data.slice(0, 3)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [visit.id, visit.sourceId, !!visit.guide]);
  if (!offered.length) return null;
  const take = async (guideId: string) => {
    const { command, auth } = useTrip.getState();
    if (!command || busy) return;
    setBusy(true);
    const answered = await command(`${path}/guide/take`, { method: 'POST', body: { guideId }, auth });
    setBusy(false);
    if (answered) await useTrip.getState().reread(null);
  };
  return (
    <section class="visit-guide-shared" data-shared-guides>
      <h3>{T.sharedTitle}</h3>
      <ul>
        {offered.map(g => (
          <li key={g.guideId} data-shared-guide={g.guideId}>
            <span>
              <strong>{g.title}</strong>
              <small>
                {T.sharedBy(g.author)} · {T.sharedSteps(g.steps, g.minutes)}
              </small>
              <small>
                <RatingLine rating={g.rating} />
              </small>
            </span>
            <button
              type="button"
              class="pill-btn primary"
              disabled={busy}
              data-action="take-shared-guide"
              onClick={() => void take(g.guideId)}
            >
              {T.take}
            </button>
          </li>
        ))}
      </ul>
      <p class="muted">{T.orAsk}</p>
    </section>
  );
}

/** The player full page (ADR 239): opened when the guide starts, the walk on the whole screen, closed back to the visit. */
function VisitGuideFull({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: preact.ComponentChildren;
}) {
  const T = COPY[lang()];
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (box && !box.open) {
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
    }
  }, []);
  return (
    <dialog
      ref={dialog}
      class="visit-guide-sheet visit-guide-full"
      aria-label={T.kicker}
      data-guide-full
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
    >
      {/* A cross at the top right, which stays there as the page scrolls (the owner, 31 December 2026); at rest it stands in the
          head's last column, beside the title and over nothing. */}
      <div class="guide-stage-head">
        <span class="guide-stage-head-end" aria-hidden="true" />
        <span>
          <small class="visit-guide-kicker">{T.kicker}</small>
          <strong>{title}</strong>
        </span>
        <button
          type="button"
          class="visit-guide-icon-btn guide-close"
          aria-label={T.close}
          data-action="guide-close"
          onClick={onClose}
        >
          <IconSvg path={CROSS} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function VisitGuideDialog({
  visit,
  trip,
  onClose,
}: {
  visit: Pick<Visit, 'id' | 'title' | 'day' | 'time' | 'place' | 'guide' | 'sourceId'>;
  /** Null for an entry of the traveller's own calendar (ADR 243): no guide of others is offered, the request names the entry. */
  trip: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const T = COPY[lang()];
  const dialog = useRef<HTMLDialogElement>(null);
  const had = useRef(visit.guide?.version ?? 0);
  useEffect(() => {
    const box = dialog.current;
    if (box && !box.open) {
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
    }
  }, []);
  // The guide the assistant saved arrives: the window closes on the player.
  useEffect(() => {
    if (visit.guide && visit.guide.version !== had.current) onClose();
  }, [visit.guide]);
  return (
    <dialog
      ref={dialog}
      class="visit-guide-sheet"
      aria-labelledby="visit-guide-title"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => e.target === dialog.current && onClose()}
    >
      <div class="visit-guide-head">
        <h2 id="visit-guide-title">{T.askTitle(visit.title)}</h2>
        <button type="button" class="visit-guide-icon-btn" aria-label={T.close} onClick={onClose}>
          <IconSvg path={CLOSE} />
        </button>
      </div>
      {trip && <SharedGuides visit={visit as Visit} trip={trip} />}
      <VisitGuideAsk visit={visit} trip={trip} />
    </dialog>
  );
}

/** The request to an assistant, written for this visit: opened in Claude or ChatGPT, or copied; the guide read again on return. */
function VisitGuideAsk({
  visit,
  trip,
}: {
  visit: Pick<Visit, 'id' | 'title' | 'day' | 'time' | 'place'>;
  trip: { id: string; name: string } | null;
}) {
  const T = COPY[lang()];
  const prompt = trip ? T.prompt(visit, trip) : T.entryPrompt(visit);
  const [copied, setCopied] = useState(false);
  const refresh = () => {
    const title = document.title;
    // Back from the assistant: the trip, or the day's calendar entries with no trip, read again.
    void (trip ? useTrip.getState().reread(null) : useTravellerToday.getState().readEntries()).then(
      () => (document.title = title),
    );
  };
  // Back from the assistant, the trip is read again: the guide it saved shows at once.
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  return (
    <div class="visit-guide-ask">
      <p>{T.askWhat}</p>
      <div class="visit-guide-assistants">
        {assistants(prompt).map(a => (
          <a key={a.name} class="pill-btn primary" href={a.href} target="_blank" rel="noopener" data-assistant={a.name}>
            <IconSvg path={SPARK} />
            {T.openIn(a.name)}
          </a>
        ))}
      </div>
      <p class="muted">{T.askNeeds}</p>
      <div class="visit-guide-more">
        <button
          type="button"
          class="link-btn"
          data-action="copy-guide-request"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(prompt)
              .then(() => setCopied(true))
              .catch(() => undefined)
          }
        >
          {copied ? T.copied : T.copyAsk}
        </button>
        <button type="button" class="link-btn" data-action="guide-refresh" onClick={refresh}>
          {T.ready}
        </button>
      </div>
    </div>
  );
}

/** Whether this browser can read aloud. */
const canSpeak = () =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
/** The phone's media controls, where the browser offers them (the lock screen, the notifications, a headset's buttons). */
const mediaSession = (): MediaSession | null =>
  typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata !== 'undefined'
    ? navigator.mediaSession
    : null;
/** Akoste's icon, beside the manifest that names it: the picture of a step without a photo. */
const appIcon = (): MediaImage[] => {
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href;
  return manifest
    ? [{ src: new URL('brand/akoste-icon-512.png', manifest).href, sizes: '512x512', type: 'image/png' }]
    : [];
};
/** Whether this browser plays a sound. */
const canPlay = () => typeof window !== 'undefined' && typeof Audio !== 'undefined';

type Step = VisitGuide['steps'][number];

/** The voice the person chose, kept on this device, by its name; none: the best this device has. */
// Each step's map, drawn from OpenStreetMap's tiles as images (ADR 187): no library to load, the same as the assistant's view.
const GUIDE_TILES = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap' };
const VOICE_KEY = 'akoste.guide.voice';
// Autoplay, chosen by the reader and kept on the device: off, each step waits for the person; on, the next is told after a pause.
const AUTO_KEY = 'akoste.guide.auto';
const AUTO_PAUSE_MS = 2500;
// How fast a device's voice reads, in characters a second at its normal rate: the point of the line when the voice says nothing of it.
const CHARS_PER_SECOND = 14;
const AUTO = 'M4 11V9a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 13v2a3 3 0 0 1-3 3H5m3 3-3-3 3-3';
function autoKept(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) === 'on';
  } catch {
    return false;
  }
}
/** The voices of the page's language, the better first: a neural or enhanced voice before the device's plain one. */
const RICH = /natural|neural|premium|enhanced|online|google|siri|wavenet|studio/i;
const voicesOf = (code: string): SpeechSynthesisVoice[] =>
  canSpeak()
    ? window.speechSynthesis
        .getVoices()
        .filter(v => v.lang.toLowerCase().startsWith(code))
        .sort(
          (a, b) =>
            Number(RICH.test(b.name)) - Number(RICH.test(a.name)) || Number(b.localService) - Number(a.localService),
        )
    : [];
const chosenVoice = (code: string): SpeechSynthesisVoice | undefined => {
  const all = voicesOf(code);
  let kept: string | null = null;
  try {
    kept = localStorage.getItem(VOICE_KEY);
  } catch {
    kept = null;
  }
  return all.find(v => v.name === kept) ?? all[0];
};
/**
 * Whether the person chose a voice of their device (ADR 240): none chosen, a step Akoste's voice told is played with its sound, and
 * the device's best voice reads the others.
 */
const deviceChosen = (): boolean => {
  try {
    return Boolean(localStorage.getItem(VOICE_KEY));
  } catch {
    return false;
  }
};

/** What is said of a step: its title, then the text written to be heard, else its history. */
const said = (step: Step) => `${step.title}. ${step.narration ?? step.history}`;

/** About how many seconds a guide lasts read aloud: some 150 words a minute. */
export const guideSeconds = (steps: Step[]) =>
  Math.max(1, Math.round((steps.reduce((sum, step) => sum + said(step).split(/\s+/).length, 0) / 150) * 60));

/** A duration as a player shows it: m:ss. */
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;

/**
 * The player of a guide, like a music player's mini player but for text: play, the step shown (« Guide · 2 / 6 » and its title), the
 * step before and after; a line of progress through the whole guide, its point moving with the voice word by word, touched to go
 * to the step there, with the step and how long the guide lasts; two lines of the step's text, all of it and the sources its facts
 * were checked in on demand. Read aloud from the step shown, on to the next until the last, by the browser's own voice in the page's
 * language.
 */
export function VisitGuideReader({
  guide,
  place,
  full = false,
  onStart,
  onDone,
  onAgain,
  straight = false,
}: {
  guide: VisitGuide;
  place?: Place | null;
  /** Every step told one after the other, whatever the reader's autoplay. */
  straight?: boolean;
  /** The full page: the guide's title, its progress, its steps to go to, every step's text at length. */
  full?: boolean;
  onStart?: () => void;
  onDone?: (stepId: string) => void;
  onAgain?: () => void;
}) {
  const T = COPY[lang()];
  const mine = guide.progress;
  const finished = new Set(mine?.completedStepIds ?? []);
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      guide.steps.findIndex(s => s.id === mine?.currentStepId),
    ),
  );
  // The step finished: the reader moves to the one the server says they are at.
  useEffect(() => {
    const i = guide.steps.findIndex(s => s.id === mine?.currentStepId);
    if (i >= 0) setAt(i);
  }, [mine?.currentStepId]);
  const [playing, setPlaying] = useState(false);
  const [spoken, setSpoken] = useState(0);
  const steps = guide.steps;
  const n = Math.min(at, steps.length - 1);
  const step = steps[n];
  const lengths = steps.map(x => said(x).length);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const before = (i: number) => lengths.slice(0, i).reduce((sum, length) => sum + length, 0);
  const progress = total ? Math.min(1, (before(n) + spoken) / total) : 0;
  // The device's voices arrive late on some browsers: the list is read again when they do.
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => voicesOf(lang()));
  // Akoste's voice tells some steps: the picker offers it first, as '', and it is the voice until the person picks one of the device.
  const voiced = canPlay() && steps.some(x => x.sound);
  const devicePick = () => (deviceChosen() || !voiced ? (chosenVoice(lang())?.name ?? '') : '');
  const [voiceName, setVoiceName] = useState(devicePick);
  useEffect(() => {
    if (!canSpeak()) return;
    const again = () => {
      setVoices(voicesOf(lang()));
      setVoiceName(name => name || devicePick());
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', again);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', again);
  }, []);
  const pickVoice = (name: string) => {
    try {
      if (name) localStorage.setItem(VOICE_KEY, name);
      else localStorage.removeItem(VOICE_KEY);
    } catch {
      /* a private window keeps nothing: the choice holds for this page */
    }
    setVoiceName(name || devicePick());
    if (playing) speak(n);
  };
  // The step's own point when a page gave it, else the visit's place.
  const point = step.location ?? (located(place) ? { lat: place.lat, lng: place.lng } : null);
  // The step's photo turned over shows its map (the owner, 31 December 2026); each step opens on its photo.
  const [flipped, setFlipped] = useState(false);
  const [turned, setTurned] = useState(false);
  // Its icon, or two taps on the photo or the map, turn it over.
  const turnOver = () => {
    setTurned(true);
    setFlipped(f => !f);
  };
  useEffect(() => {
    setFlipped(false);
    setTurned(false);
  }, [step.id]);
  const [auto, setAuto] = useState(autoKept);
  // A step finished, a burst of confetti: its key changes so that it plays again.
  const [cheer, setCheer] = useState(0);
  // A step the reader leaves forward is a step they did (ADR 239): ⏭, or autoplay moving on, finishes it on the server.
  const doneNow = useRef({ onDone, finished });
  doneNow.current = { onDone, finished };
  const finishStep = (stepId: string) => {
    const { onDone: tell, finished: did } = doneNow.current;
    if (!tell || did.has(stepId)) return;
    setCheer(c => c + 1);
    tell(stepId);
  };
  const autoNow = useRef(auto);
  if (straight) autoNow.current = true;
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ticking = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const flipAuto = () => {
    const next = !auto;
    autoNow.current = next;
    setAuto(next);
    try {
      localStorage.setItem(AUTO_KEY, next ? 'on' : 'off');
    } catch {
      /* a private window keeps nothing: the choice holds for this page */
    }
  };
  // Each reading has its turn: a piece that ends after the reading was stopped or moved says nothing more.
  const turn = useRef(0);
  // The sound of the step Akoste's voice told, played in one element the page keeps.
  const player = useRef<HTMLAudioElement | null>(null);
  const hush = () => {
    clearTimeout(later.current);
    clearInterval(ticking.current);
    if (canSpeak()) window.speechSynthesis.cancel();
    player.current?.pause();
  };
  const speak = (i: number) => {
    hush();
    setSpoken(0);
    const mine = ++turn.current;
    const sound = deviceChosen() ? null : steps[i].sound;
    if (sound && canPlay()) return play(i, sound.url, mine);
    if (!canSpeak()) return setPlaying(false);
    tell(i, mine);
  };
  // Akoste's voice: the step's sound, its point moving with the time played; a sound that does not play leaves the step to the device.
  const play = (i: number, url: string, mine: number) => {
    const audio = (player.current ??= new Audio());
    audio.src = url;
    audio.ontimeupdate = () => {
      if (turn.current !== mine || !audio.duration) return;
      setSpoken(Math.min(lengths[i] - 1, Math.floor((audio.currentTime / audio.duration) * lengths[i])));
    };
    audio.onended = () => turn.current === mine && told(i);
    audio.onerror = () => {
      if (turn.current !== mine) return;
      if (canSpeak()) tell(i, mine);
      else setPlaying(false);
    };
    audio
      .play()
      .then(() => turn.current === mine && announce(i))
      .catch(() => turn.current === mine && audio.onerror?.(new Event('error')));
  };
  // The step told, the voice stops: the next one is the person's to ask for, with ⏭, which finishes this one.
  // With autoplay, the step told is finished and the next is told after a pause, the reader moved to it; the last one ends the reading.
  const told = (i: number) => {
    setSpoken(lengths[i]);
    if (autoNow.current && i < steps.length - 1) {
      finishStep(steps[i].id);
      later.current = setTimeout(() => {
        setAt(i + 1);
        speak(i + 1);
      }, AUTO_PAUSE_MS);
      return;
    }
    setPlaying(false);
  };
  // The device's voice, piece by piece.
  const tell = (i: number, mine: number) => {
    const synth = window.speechSynthesis;
    const phrases = phrasing(steps[i]);
    const voice = chosenVoice(lang());
    const finish = () => told(i);
    const piece = (k: number) => {
      if (turn.current !== mine) return;
      if (k >= phrases.length) return finish();
      const phrase = phrases[k];
      const say = new SpeechSynthesisUtterance(phrase.text);
      say.lang = lang() === 'en' ? 'en-GB' : 'fr-FR';
      try {
        if (voice) say.voice = voice;
      } catch {
        /* a voice the browser no longer has: its own speaks */
      }
      say.rate = 0.9;
      say.pitch = phrase.asks ? 1.1 : 1;
      // The voice says where it is on some devices only (onboundary): elsewhere the point moves with the time told, at the voice's
      // usual pace, and never past the piece's end before the voice has finished it.
      const began = Date.now();
      const end = phrase.start + phrase.text.length;
      clearInterval(ticking.current);
      setSpoken(at => Math.max(at, phrase.start));
      ticking.current = setInterval(() => {
        const guess = phrase.start + Math.floor(((Date.now() - began) / 1000) * CHARS_PER_SECOND * say.rate);
        setSpoken(at => Math.max(at, Math.min(end - 1, guess)));
      }, 250);
      say.onboundary = e => setSpoken(at => Math.max(at, phrase.start + e.charIndex));
      say.onend = () => {
        clearInterval(ticking.current);
        if (turn.current !== mine) return;
        setSpoken(at => Math.max(at, end));
        later.current = setTimeout(() => piece(k + 1), k < phrases.length - 1 ? phrase.pause : 0);
      };
      synth.speak(say);
    };
    piece(0);
  };
  const go = (i: number) => {
    setAt(i);
    setSpoken(0);
    if (playing) speak(i);
  };
  // Forward: the step is finished, and the reader moves on; on the last step, finishing it is all that is left.
  const forward = () => {
    finishStep(step.id);
    if (n < steps.length - 1) go(n + 1);
  };
  const lastDone = n >= steps.length - 1 && (!onDone || finished.has(step.id));
  const toggle = () => {
    if (playing) {
      turn.current++;
      hush();
      setPlaying(false);
    } else {
      setPlaying(true);
      speak(n);
    }
  };
  // On the lock screen and in the notifications (the owner, 31 December 2026): while Akoste's voice plays, the phone shows the step
  // and its guide, and its buttons play, pause, go back a step or move on, the person in another app, Google Maps say. The device's
  // own voice has no such controls: the phone stops it when the page leaves the screen.
  const controls = useRef({ play: () => {}, pause: () => {}, back: () => {}, next: () => {} });
  controls.current = {
    play: () => !playing && toggle(),
    pause: () => playing && toggle(),
    back: () => n > 0 && go(n - 1),
    next: () => !lastDone && forward(),
  };
  const ours = useRef(false);
  const announce = (i: number) => {
    const session = mediaSession();
    if (!session) return;
    ours.current = true;
    const s = steps[i];
    try {
      session.metadata = new MediaMetadata({
        title: s.title,
        artist: guide.title,
        album: 'Akoste',
        artwork: s.photo ? [{ src: s.photo.url }] : appIcon(),
      });
      session.playbackState = 'playing';
    } catch {
      /* a browser that refuses a field keeps the rest */
    }
    const on = (action: MediaSessionAction, act: () => void) => {
      try {
        session.setActionHandler(action, act);
      } catch {
        /* an action this browser does not know */
      }
    };
    on('play', () => controls.current.play());
    on('pause', () => controls.current.pause());
    on('previoustrack', () => controls.current.back());
    on('nexttrack', () => controls.current.next());
  };
  useEffect(() => {
    const session = mediaSession();
    if (session && ours.current) session.playbackState = playing ? 'playing' : 'paused';
  }, [playing]);
  // Gone from the page, it stops talking, and leaves the phone's controls.
  useEffect(
    () => () => {
      turn.current++;
      hush();
      const session = mediaSession();
      if (!session || !ours.current) return;
      session.metadata = null;
      session.playbackState = 'none';
      for (const action of ['play', 'pause', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) {
        try {
          session.setActionHandler(action, null);
        } catch {
          /* an action this browser does not know */
        }
      }
    },
    [],
  );
  if (full) {
    // The step's own time, read aloud: the line of a track, its point moving with the voice.
    const stepSeconds = (!deviceChosen() && step.sound?.seconds) || guideSeconds([step]);
    const told = lengths[n] ? Math.min(1, spoken / lengths[n]) : 0;
    const allDone = (mine?.completedSteps ?? 0) >= steps.length;
    return (
      <section class={`guide-stage${playing ? ' playing' : ''}`} aria-label={T.read} data-guide-player="full">
        <figure
          class={`guide-art${turned ? ' turned' : ''}`}
          key={`${step.id}:${flipped}`}
          onClick={step.photo && point ? onDoubleTap(turnOver) : undefined}
        >
          {step.photo && point && (
            <button
              type="button"
              class="guide-flip"
              aria-label={flipped ? T.showPhoto : T.showMap}
              aria-pressed={flipped}
              data-action="guide-flip"
              onClick={turnOver}
            >
              <IconSvg path={flipped ? PHOTO : MAP} />
            </button>
          )}
          {step.photo && !flipped ? (
            <>
              <img src={step.photo.url} alt={step.title} loading="lazy" referrerpolicy="no-referrer" data-guide-photo />
              <figcaption>
                {step.photo.page ? (
                  <a href={step.photo.page} target="_blank" rel="noopener noreferrer">
                    {step.photo.credit}
                  </a>
                ) : (
                  step.photo.credit
                )}
              </figcaption>
            </>
          ) : point ? (
            <div class="visit-guide-map" data-guide-map data-lat={point.lat} data-lng={point.lng}>
              <GuideMap title={step.title} n={n + 1} point={point} />
            </div>
          ) : (
            <div class="guide-art-plain" aria-hidden="true">
              <span class="guide-disc">
                <span>{n + 1}</span>
              </span>
            </div>
          )}
        </figure>
        <div class="guide-track">
          <h2 class="visit-guide-step-title">{step.title}</h2>
          <p class="guide-artist">
            {guide.title} · {T.stepOf(n + 1, steps.length)}
          </p>
        </div>
        <div class="guide-scrub" aria-hidden="true">
          <i style={{ width: `${told * 100}%` }} />
          <em style={{ left: `${told * 100}%` }} />
        </div>
        <div class="guide-times" aria-hidden="true">
          <span>{clock(told * stepSeconds)}</span>
          <span>{clock(stepSeconds)}</span>
        </div>
        <div class="guide-controls">
          <button
            type="button"
            class="guide-skip"
            aria-label={T.prev}
            data-action="guide-prev"
            disabled={n === 0}
            onClick={() => go(n - 1)}
          >
            <IconSvg path={PREV} />
          </button>
          {(canSpeak() || voiced) && (
            <button
              type="button"
              class="guide-play"
              data-action="guide-listen"
              aria-label={playing ? T.pause : T.listen}
              aria-pressed={playing}
              onClick={toggle}
            >
              <IconSvg path={playing ? PAUSE : PLAY} />
            </button>
          )}
          <button
            type="button"
            class="guide-skip"
            aria-label={n >= steps.length - 1 ? T.stepDone : T.next}
            data-action="guide-next"
            disabled={lastDone}
            onClick={forward}
          >
            <IconSvg path={n >= steps.length - 1 ? CHECK : NEXT} />
          </button>
        </div>
        {/* Autoplay under the controls, named (the owner, 31 December 2026): the three controls stay centred on the play button, and
            what the switch does is read, not guessed from an icon. */}
        {(canSpeak() || voiced) && (
          <div class="guide-auto-row">
            <button
              type="button"
              class={`guide-auto${auto ? ' on' : ''}`}
              aria-pressed={auto}
              data-action="guide-auto"
              onClick={flipAuto}
            >
              <IconSvg path={AUTO} />
              <span>{T.auto}</span>
            </button>
          </div>
        )}
        {cheer > 0 && (
          <span class="guide-cheer" key={cheer} aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => (
              <i key={i} style={{ '--k': i } as any} />
            ))}
          </span>
        )}
        <div class="guide-card guide-lyrics">
          <h3>{T.story}</h3>
          {step.history
            .split(/\n+/)
            .filter(line => line.trim())
            .map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          {(
            [
              [T.see, step.whatToSee],
              [T.know, step.whatToKnow],
            ] as const
          )
            .filter(([, points]) => points.length)
            .map(([label, points]) => (
              <div key={label} class="visit-guide-points">
                <strong>{label}</strong>
                <ul>
                  {points.map(p => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
        <div class="guide-card guide-queue">
          <h3>
            {T.queue}
            <small data-guide-done>{T.doneOf(mine?.completedSteps ?? 0, steps.length)}</small>
          </h3>
          <ol>
            {steps.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={i === n ? 'step' : undefined}
                  data-done={finished.has(s.id) ? 'true' : undefined}
                  onClick={() => go(i)}
                >
                  <span class="guide-queue-n" aria-hidden="true">
                    {i === n && playing ? (
                      <span class="visit-guide-eq">
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : finished.has(s.id) ? (
                      <IconSvg path={CHECK} />
                    ) : (
                      i + 1
                    )}
                  </span>
                  <span class="guide-queue-title">{s.title}</span>
                </button>
              </li>
            ))}
          </ol>
          {allDone && onAgain && (
            <button type="button" class="link-btn" data-action="guide-again" onClick={onAgain}>
              {T.again}
            </button>
          )}
        </div>
        <div class="guide-card guide-about">
          {voices.length + Number(voiced) > 1 && (
            <label class="visit-guide-voice">
              {T.voice}
              <select
                data-guide-voice
                value={voiceName}
                onChange={e => pickVoice((e.target as HTMLSelectElement).value)}
              >
                {voiced && <option value="">{T.voiceAkoste}</option>}
                {voices.map(v => (
                  <option key={v.name} value={v.name}>
                    {v.name.replace(/^(Microsoft|Google|Apple)\s+/, '')}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p class="visit-guide-checked">
            <IconSvg path={CHECK} />
            {T.sources(guide.sources.length)}
          </p>
          <ul class="visit-guide-sources">
            {guide.sources.map(source => (
              <li key={source.id}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title}
                </a>
                {source.publisher && <small> · {source.publisher}</small>}
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }
  // The mini player, like a music app's: the step's artwork, its title, how far the reader went, done and play; touched, the full page.
  const doneCount = mine?.completedSteps ?? 0;
  return (
    <section class={`guide-mini${playing ? ' playing' : ''}`} aria-label={T.read} data-guide-player>
      <button type="button" class="guide-mini-open" data-action="guide-start" onClick={onStart}>
        {/* Said before what the button shows, so that its name holds its visible text. */}
        <span class="sr-only">{doneCount ? T.resumeGuide : T.startGuide}, </span>
        <span class="guide-mini-art" aria-hidden="true">
          {step.photo && <img src={step.photo.url} alt="" loading="lazy" referrerpolicy="no-referrer" />}
          {playing ? (
            <span class="visit-guide-eq">
              <i />
              <i />
              <i />
            </span>
          ) : step.photo ? null : (
            n + 1
          )}
        </span>
        <span class="guide-mini-meta">
          <strong class="visit-guide-step-title">{step.title}</strong>
          <small>
            {T.miniStep(n + 1, steps.length)}
            <span class="guide-mini-done" data-guide-done>
              {' · '}
              {T.miniDone(doneCount)}
            </span>
          </small>
        </span>
      </button>
      {onDone &&
        (finished.has(step.id) ? (
          <span class="guide-mini-check done" aria-label={T.stepIsDone} role="img">
            <IconSvg path={CHECK} />
          </span>
        ) : (
          <button
            type="button"
            class="guide-mini-check"
            aria-label={n >= steps.length - 1 ? T.stepDone : T.next}
            data-action="guide-next"
            onClick={() => onDone(step.id)}
          >
            <IconSvg path={n >= steps.length - 1 ? CHECK : NEXT} />
          </button>
        ))}
      {(canSpeak() || voiced) && (
        <button
          type="button"
          class="guide-mini-play"
          data-action="guide-listen"
          aria-label={playing ? T.pause : T.listen}
          aria-pressed={playing}
          onClick={toggle}
        >
          <IconSvg path={playing ? PAUSE : PLAY} />
        </button>
      )}
      <span class="guide-mini-line" aria-hidden="true" data-progress={progress.toFixed(3)}>
        <i style={{ width: `${progress * 100}%` }} />
      </span>
    </section>
  );
}
