import { useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { lang } from '@web/lib/akoste';
import type { Visit } from '@web/lib/trip';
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
    less: 'Réduire',
    askTitle: (title: string) => `Créer le guide de «\u00a0${title}\u00a0»`,
    askWhat:
      'Votre assistant prépare les étapes de la visite, avec leur histoire et ce qu’il faut voir ou savoir, chaque fait vérifié dans des sources qu’il cite. Le guide arrive ici, à lire ou à écouter sur place.',
    askNeeds: 'Il faut avoir connecté Akoste à votre assistant.',
    openIn: (name: string) => `Préparer avec ${name}`,
    copyAsk: 'Copier la demande',
    copied: 'Demande copiée',
    ready: 'Le guide est prêt ? Actualiser',
    remake: 'Refaire le guide de la visite',
    prompt: (v: Visit, trip: { id: string; name: string }) =>
      [
        `Avec Akoste, prépare le guide de visite de « ${v.title} »${v.place?.name ? ` (${v.place.name})` : ''}, le ${v.day}${v.time ? ` à ${v.time}` : ''}, de mon voyage « ${trip.name} » (tripId ${trip.id}, visitId ${v.id}).`,
        'Suis le skill trip-guide d’Akoste : des étapes dans l’ordre de la visite, chacune avec son histoire, ce qu’il faut voir et ce qu’il faut savoir, en français, à lire ou à écouter sur place.',
        'Vérifie chaque fait dans des sources fiables que tu cites (site officiel, monument, office de tourisme, encyclopédie), n’invente rien, puis montre-moi le guide avant de l’enregistrer sur la visite.',
      ].join('\n'),
  },
  en: {
    read: 'Guide',
    create: 'Create the guide to the visit',
    close: 'Close',
    stepOf: (n: number, of: number) => `Step ${n} of ${of}`,
    prev: 'Previous step',
    next: 'Next step',
    listen: 'Listen',
    pause: 'Pause',
    sources: (n: number) => `${n} checked source${n > 1 ? 's' : ''}`,
    readAll: 'Read all',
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

/** A visit's guide in the bubble the visit opens on « Aujourd'hui »: its player (the storm visit-guide). */
export function VisitGuidePlayer({ guide }: { guide: NonNullable<Visit['guide']> }) {
  return <VisitGuideReader guide={guide} />;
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
  const had = useRef(visit.guide);
  useEffect(() => {
    const box = dialog.current;
    if (box && !box.open) {
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
    }
  }, []);
  // The guide the assistant saved arrives: the window closes on the player.
  useEffect(() => {
    if (visit.guide?.steps?.length && visit.guide !== had.current) onClose();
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

/** What is said of a step: its title, then its text. */
const said = (step: { title: string; text: string }) => `${step.title}. ${step.text}`;

/** About how many seconds a guide lasts read aloud: some 150 words a minute. */
export const guideSeconds = (steps: { title: string; text: string }[]) =>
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
export function VisitGuideReader({ guide }: { guide: NonNullable<Visit['guide']> }) {
  const T = COPY[lang()];
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [spoken, setSpoken] = useState(0);
  const [open, setOpen] = useState(false);
  const steps = guide.steps;
  const n = Math.min(at, steps.length - 1);
  const step = steps[n];
  const lengths = steps.map(x => said(x).length);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const before = (i: number) => lengths.slice(0, i).reduce((sum, length) => sum + length, 0);
  const progress = total ? Math.min(1, (before(n) + spoken) / total) : 0;
  const seconds = guideSeconds(steps);
  const speak = (i: number) => {
    if (!canSpeak()) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    setSpoken(0);
    const say = new SpeechSynthesisUtterance(said(steps[i]));
    say.lang = lang() === 'en' ? 'en-GB' : 'fr-FR';
    say.rate = 0.95;
    say.onboundary = e => setSpoken(e.charIndex);
    say.onend = () => {
      if (i + 1 < steps.length) {
        setAt(i + 1);
        speak(i + 1);
      } else {
        setSpoken(lengths[i]);
        setPlaying(false);
      }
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
    <section class={`visit-guide-player${playing ? ' playing' : ''}`} aria-label={T.read} data-guide-player>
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
          <b key={i} style={{ left: `${(before(i + 1) / total) * 100}%` }} />
        ))}
        <em style={{ left: `${progress * 100}%` }} />
      </div>
      <div class="visit-guide-times" aria-hidden="true">
        <span>{clock(progress * seconds)}</span>
        <span>{clock(seconds)}</span>
      </div>
      <div class={`visit-guide-text${open ? ' long' : ''}`}>
        {step.text
          .split(/\n+/)
          .filter(line => line.trim())
          .map((line, i) => (
            <p key={i}>{line}</p>
          ))}
      </div>
      <button
        type="button"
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
      {open && (
        <ul class="visit-guide-sources">
          {guide.sources.map(source => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.title || new URL(source.url).hostname}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
