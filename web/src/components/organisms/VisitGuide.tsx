import { useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { lang } from '@web/lib/akoste';
import { S } from '@web/lib/akoste';
import { MapBox } from '@web/components/atoms/MapBox';
import { located, type Place, type Visit, type VisitGuide, type VisitGuideSummary } from '@web/lib/trip';
import { useTrip } from '@web/stores/trip';

/** A spark: made by an assistant. */
const SPARK =
  'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z';
const PLAY = 'M7 4.5v15l12-7.5z';
const PAUSE = 'M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z';
/** Skip back and forward, a player's. */
const PREV = 'M6 5.5v13M19 6v12l-9.5-6z';
const NEXT = 'M18 5.5v13M5 6v12l9.5-6z';
const CHEVRON = 'M6 9l6 6 6-6';
const CHECK = 'm5 12.5 4.5 4.5L19 7.5';
const CLOSE = 'M6 6l12 12M18 6L6 18';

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
    startGuide: 'Commencer le guide',
    resumeGuide: 'Reprendre le guide',
    kicker: 'Guide de visite',
    steps: 'Les étapes',
    voice: 'Voix',
    voiceAuto: 'Automatique',
    stepMap: (title: string) => `Carte : ${title}`,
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
    prompt: (v: Visit, trip: { id: string; name: string }) =>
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
    startGuide: 'Start the guide',
    resumeGuide: 'Resume the guide',
    kicker: 'Visit guide',
    steps: 'The steps',
    voice: 'Voice',
    voiceAuto: 'Automatic',
    stepMap: (title: string) => `Map: ${title}`,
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
    prompt: (v: Visit, trip: { id: string; name: string }) =>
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

/**
 * A visit's guide in the bubble the visit opens on « Aujourd'hui »: its player (ADR 238). The trip says only that there is one; the
 * guide itself is read when the bubble opens, once per version.
 */
export function VisitGuidePlayer({
  tripId,
  visitId,
  summary,
  place,
}: {
  tripId: string;
  visitId: string;
  summary: VisitGuideSummary;
  /** The visit's place: the map of a step without a point of its own shows it. */
  place?: Place | null;
}) {
  const key = `${summary.guideId}@${summary.version}`;
  const [guide, setGuide] = useState<VisitGuide | null>(read.get(key) ?? null);
  useEffect(() => {
    if (read.has(key)) return setGuide(read.get(key)!);
    let live = true;
    void S()
      .call<VisitGuide>(`/trips/${encodeURIComponent(tripId)}/visits/${encodeURIComponent(visitId)}/guide`, {
        auth: useTrip.getState().auth,
      })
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
  const path = `/trips/${encodeURIComponent(tripId)}/visits/${encodeURIComponent(visitId)}/guide`;
  // A step finished or the walk started over (ADR 239): the reader's own progress, read again as the server keeps it.
  const [full, setFull] = useState(false);
  const act = async (what: 'start' | 'complete-step' | 'reset', stepId?: string) => {
    const { command, auth } = useTrip.getState();
    if (!command) return;
    const answered = await command(`${path}/${what}`, { method: 'POST', body: stepId ? { stepId } : {}, auth });
    if (!answered) return;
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
        onStart={() => {
          setFull(true);
          void act('start');
        }}
      />
      {full && (
        <VisitGuideFull onClose={() => setFull(false)}>
          <VisitGuideReader guide={guide} place={place} full onDone={done} onAgain={again} />
        </VisitGuideFull>
      )}
    </>
  );
}

/** The player full page (ADR 239): opened when the guide starts, the walk on the whole screen, closed back to the visit. */
function VisitGuideFull({ onClose, children }: { onClose: () => void; children: preact.ComponentChildren }) {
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
      <div class="visit-guide-head">
        <small class="visit-guide-kicker">{T.kicker}</small>
        <button
          type="button"
          class="visit-guide-icon-btn"
          aria-label={T.close}
          data-action="guide-close"
          onClick={onClose}
        >
          <IconSvg path={CLOSE} />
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
  visit: Visit;
  trip: { id: string; name: string };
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
      <VisitGuideAsk visit={visit} trip={trip} />
    </dialog>
  );
}

/** The request to an assistant, written for this visit: opened in Claude or ChatGPT, or copied; the guide read again on return. */
function VisitGuideAsk({ visit, trip }: { visit: Visit; trip: { id: string; name: string } }) {
  const T = COPY[lang()];
  const prompt = T.prompt(visit, trip);
  const [copied, setCopied] = useState(false);
  const refresh = () => {
    const title = document.title;
    void useTrip
      .getState()
      .reread(null)
      .then(() => (document.title = title));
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

type Step = VisitGuide['steps'][number];

/** The voice the person chose, kept on this device, by its name; none: the best this device has. */
const VOICE_KEY = 'akoste.guide.voice';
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
}: {
  guide: VisitGuide;
  place?: Place | null;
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
  const [open, setOpen] = useState(full);
  const steps = guide.steps;
  const n = Math.min(at, steps.length - 1);
  const step = steps[n];
  const lengths = steps.map(x => said(x).length);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const before = (i: number) => lengths.slice(0, i).reduce((sum, length) => sum + length, 0);
  const progress = total ? Math.min(1, (before(n) + spoken) / total) : 0;
  const seconds = guideSeconds(steps);
  // The device's voices arrive late on some browsers: the list is read again when they do.
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => voicesOf(lang()));
  const [voiceName, setVoiceName] = useState(() => chosenVoice(lang())?.name ?? '');
  useEffect(() => {
    if (!canSpeak()) return;
    const again = () => {
      setVoices(voicesOf(lang()));
      setVoiceName(name => name || chosenVoice(lang())?.name || '');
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
    setVoiceName(name || chosenVoice(lang())?.name || '');
    if (playing) speak(n);
  };
  // The step's own point when a page gave it, else the visit's place.
  const point = step.location ?? (located(place) ? { lat: place.lat, lng: place.lng } : null);
  const speak = (i: number) => {
    if (!canSpeak()) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    setSpoken(0);
    const say = new SpeechSynthesisUtterance(said(steps[i]));
    say.lang = lang() === 'en' ? 'en-GB' : 'fr-FR';
    const voice = chosenVoice(lang());
    try {
      if (voice) say.voice = voice;
    } catch {
      /* a voice the browser no longer has: its own speaks */
    }
    say.rate = 0.9;
    say.onboundary = e => setSpoken(e.charIndex);
    // The step told, the voice stops: the next one is the person's to ask for, by finishing this one (« Étape terminée »).
    say.onend = () => {
      setSpoken(lengths[i]);
      setPlaying(false);
    };
    synth.speak(say);
  };
  const go = (i: number) => {
    setAt(i);
    setSpoken(0);
    if (playing) speak(i);
  };
  const toggle = () => {
    if (playing) {
      window.speechSynthesis.cancel();
      setPlaying(false);
    } else {
      setPlaying(true);
      speak(n);
    }
  };
  // The line touched: the step at that point of the guide.
  const seek = (e: MouseEvent) => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const point = ((e.clientX - box.left) / box.width) * total;
    let i = 0;
    while (i < steps.length - 1 && before(i + 1) <= point) i++;
    go(i);
  };
  // Gone from the page, it stops talking.
  useEffect(() => () => void (canSpeak() && window.speechSynthesis.cancel()), []);
  return (
    <section
      class={`visit-guide-player${playing ? ' playing' : ''}${full ? ' full' : ''}`}
      aria-label={T.read}
      data-guide-player={full ? 'full' : ''}
    >
      {full && (
        <>
          <h2 class="visit-guide-full-title">{guide.title}</h2>
          <div class="visit-guide-full-bar" aria-hidden="true">
            <i style={{ width: `${((mine?.completedSteps ?? 0) / steps.length) * 100}%` }} />
          </div>
          <ol class="visit-guide-steps" aria-label={T.steps}>
            {steps.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={i === n ? 'step' : undefined}
                  data-done={finished.has(s.id) ? 'true' : undefined}
                  onClick={() => go(i)}
                >
                  <span aria-hidden="true">{finished.has(s.id) ? '✓' : i + 1}</span>
                  {s.title}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      <div class="visit-guide-bar">
        {canSpeak() && (
          <button
            type="button"
            class="visit-guide-play"
            data-action="guide-listen"
            aria-label={playing ? T.pause : T.listen}
            aria-pressed={playing}
            onClick={toggle}
          >
            <IconSvg path={playing ? PAUSE : PLAY} />
          </button>
        )}
        <div class="visit-guide-meta">
          <small class="visit-guide-count" aria-live="polite">
            <span class="visit-guide-eq" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span class="sr-only">{T.stepOf(n + 1, steps.length)}</span>
            <span aria-hidden="true">
              {T.read} · {n + 1} / {steps.length}
            </span>
          </small>
          <h3 class="visit-guide-step-title">{step.title}</h3>
        </div>
        <button
          type="button"
          class="visit-guide-skip"
          aria-label={T.prev}
          data-action="guide-prev"
          disabled={n === 0}
          onClick={() => go(n - 1)}
        >
          <IconSvg path={PREV} />
        </button>
        <button
          type="button"
          class="visit-guide-skip"
          aria-label={T.next}
          data-action="guide-next"
          disabled={n >= steps.length - 1}
          onClick={() => go(n + 1)}
        >
          <IconSvg path={NEXT} />
        </button>
      </div>
      <div class="visit-guide-line" aria-hidden="true" onClick={seek} data-progress={progress.toFixed(3)}>
        <i style={{ width: `${progress * 100}%` }} />
        {steps.slice(1).map((_, i) => (
          <b
            key={i}
            class={finished.has(steps[i].id) ? 'done' : undefined}
            style={{ left: `${(before(i + 1) / total) * 100}%` }}
          />
        ))}
        <em style={{ left: `${progress * 100}%` }} />
      </div>
      <div class="visit-guide-times" aria-hidden="true">
        <span>{clock(progress * seconds)}</span>
        <span>{clock(seconds)}</span>
      </div>
      {onStart && (
        <div class="visit-guide-progress">
          <small data-guide-done>{T.doneOf(mine?.completedSteps ?? 0, steps.length)}</small>
          <button type="button" class="pill-btn primary" data-action="guide-start" onClick={onStart}>
            <IconSvg path={PLAY} />
            {mine?.completedSteps ? T.resumeGuide : T.startGuide}
          </button>
        </div>
      )}
      {onDone && (
        <div class="visit-guide-progress">
          <small data-guide-done>{T.doneOf(mine?.completedSteps ?? 0, steps.length)}</small>
          {finished.has(step.id) ? (
            (mine?.completedSteps ?? 0) >= steps.length &&
            onAgain && (
              <button type="button" class="link-btn" data-action="guide-again" onClick={onAgain}>
                {T.again}
              </button>
            )
          ) : (
            <button type="button" class="pill-btn" data-action="guide-step-done" onClick={() => onDone(step.id)}>
              <IconSvg path={CHECK} />
              {T.stepDone}
            </button>
          )}
        </div>
      )}
      {point && (
        <MapBox
          key={`${step.id}@${point.lat},${point.lng}`}
          class="visit-guide-map"
          role="img"
          aria-label={T.stepMap(step.title)}
          data-guide-map
          draw={box =>
            (window as any).AkosteMap?.place(box, { latitude: point.lat, longitude: point.lng, label: step.title })
          }
        />
      )}
      <div class={`visit-guide-text${open ? ' long' : ''}`}>
        {step.history
          .split(/\n+/)
          .filter(line => line.trim())
          .map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        {open &&
          (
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
                  {points.map(point => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </div>
            ))}
      </div>
      <button
        type="button"
        hidden={full}
        class="visit-guide-more"
        data-action="guide-more"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span class="visit-guide-more-read">
          {open ? T.less : T.readAll}
          <IconSvg path={CHEVRON} />
        </span>
        <span class="visit-guide-checked">
          <IconSvg path={CHECK} />
          {T.sources(guide.sources.length)}
        </span>
      </button>
      {open && voices.length > 1 && (
        <label class="visit-guide-voice">
          {T.voice}
          <select data-guide-voice value={voiceName} onChange={e => pickVoice((e.target as HTMLSelectElement).value)}>
            {voices.map(v => (
              <option key={v.name} value={v.name}>
                {v.name.replace(/^(Microsoft|Google|Apple)\s+/, '')}
              </option>
            ))}
          </select>
        </label>
      )}
      {open && (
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
      )}
    </section>
  );
}
