import { useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { lang } from '@web/lib/akoste';
import type { Visit } from '@web/lib/trip';
import { useTrip } from '@web/stores/trip';

/** An open book. */
const BOOK = 'M2 4.5h6a4 4 0 0 1 4 4V20a3 3 0 0 0-3-3H2zM22 4.5h-6a4 4 0 0 0-4 4V20a3 3 0 0 1 3-3h7z';
/** A spark: made by an assistant. */
const SPARK =
  'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z';
const PLAY = 'M7 4.5v15l12-7.5z';
const PAUSE = 'M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z';
const PREV = 'M15 6l-6 6 6 6';
const NEXT = 'M9 6l6 6-6 6';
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
    sources: (n: number) => `Vérifié dans ${n} source${n > 1 ? 's' : ''}`,
    askTitle: (title: string) => `Créer le guide de «\u00a0${title}\u00a0»`,
    askWhat:
      'Votre assistant prépare les étapes de la visite, avec leur histoire et ce qu’il faut voir ou savoir, chaque fait vérifié dans des sources qu’il cite. Le guide arrive ici, à lire ou à écouter sur place.',
    askNeeds: 'Il faut avoir connecté Akoste à votre assistant.',
    openIn: (name: string) => `Préparer avec ${name}`,
    copyAsk: 'Copier la demande',
    copied: 'Demande copiée',
    ready: 'Le guide est prêt ? Actualiser',
    remake: 'Refaire',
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
    sources: (n: number) => `Checked in ${n} source${n > 1 ? 's' : ''}`,
    askTitle: (title: string) => `Create the guide to “${title}”`,
    askWhat:
      'Your assistant prepares the steps of the visit, with their history and what to see or know, each fact checked in sources it names. The guide comes back here, to read or to listen to on the spot.',
    askNeeds: 'Akoste must be connected to your assistant.',
    openIn: (name: string) => `Prepare with ${name}`,
    copyAsk: 'Copy the request',
    copied: 'Request copied',
    ready: 'Is the guide ready? Refresh',
    remake: 'Redo',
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

/**
 * A visit's guide in the bubble the visit opens on « Aujourd'hui » (the storm visit-guide): with a guide, the bubble is its player,
 * one step at a time, read or listened to; without one, the button that asks the traveller's assistant for it.
 */
export function VisitGuideButton({ visit, trip }: { visit: Visit; trip: { id: string; name: string } }) {
  const T = COPY[lang()];
  const [asking, setAsking] = useState(false);
  const has = !!visit.guide?.steps?.length;
  return (
    <>
      {has ? (
        <VisitGuideReader guide={visit.guide!} onRemake={() => setAsking(true)} />
      ) : (
        <button type="button" class="visit-guide-btn" data-action="visit-guide" onClick={() => setAsking(true)}>
          <IconSvg path={SPARK} />
          <span>{T.create}</span>
        </button>
      )}
      {asking && <VisitGuideDialog visit={visit} trip={trip} onClose={() => setAsking(false)} />}
    </>
  );
}

function VisitGuideDialog({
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

/**
 * The player of a guide, like a music player's but for text: the step shown with its title and its text, where it stands among them
 * (a bar of segments, « 2 / 6 »), the step before and after, and « play » that reads it aloud, then the next, until the last, in the
 * browser's own voice and the page's language. Under it, the sources its facts were checked in.
 */
export function VisitGuideReader({ guide, onRemake }: { guide: NonNullable<Visit['guide']>; onRemake?: () => void }) {
  const T = COPY[lang()];
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [long, setLong] = useState(false);
  const [sources, setSources] = useState(false);
  const steps = guide.steps;
  const n = Math.min(at, steps.length - 1);
  const step = steps[n];
  const speak = (i: number) => {
    if (!canSpeak()) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const s = steps[i];
    const say = new SpeechSynthesisUtterance(`${s.title}. ${s.text}`);
    say.lang = lang() === 'en' ? 'en-GB' : 'fr-FR';
    say.rate = 0.95;
    say.onend = () => {
      if (i + 1 < steps.length) {
        setAt(i + 1);
        setLong(false);
        speak(i + 1);
      } else setPlaying(false);
    };
    synth.speak(say);
  };
  const go = (i: number) => {
    setAt(i);
    setLong(false);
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
  // Gone from the page, it stops talking.
  useEffect(() => () => void (canSpeak() && window.speechSynthesis.cancel()), []);
  return (
    <section class={`visit-guide-player${playing ? ' playing' : ''}`} aria-label={T.read} data-guide-player>
      <div class="visit-guide-top">
        <span class="visit-guide-label">
          <IconSvg path={BOOK} />
          {T.read}
        </span>
        <span class="visit-guide-count" aria-live="polite">
          <span class="sr-only">{T.stepOf(n + 1, steps.length)}</span>
          <span aria-hidden="true">
            {n + 1} / {steps.length}
          </span>
        </span>
      </div>
      <div class="visit-guide-progress" aria-hidden="true">
        {steps.map((_, i) => (
          <button
            type="button"
            tabIndex={-1}
            key={i}
            class={i < n ? 'past' : i === n ? 'on' : ''}
            onClick={() => go(i)}
          />
        ))}
      </div>
      <h3 class="visit-guide-step-title">{step.title}</h3>
      <div class={`visit-guide-text${long ? ' long' : ''}`} onClick={() => setLong(true)}>
        {step.text
          .split(/\n+/)
          .filter(line => line.trim())
          .map((line, i) => (
            <p key={i}>{line}</p>
          ))}
      </div>
      <div class="visit-guide-controls">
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
      <div class="visit-guide-foot">
        <button
          type="button"
          class="link-btn"
          data-action="guide-sources"
          aria-expanded={sources}
          onClick={() => setSources(!sources)}
        >
          {T.sources(guide.sources.length)}
        </button>
        {onRemake && (
          <button type="button" class="link-btn" data-action="guide-remake" onClick={onRemake}>
            {T.remake}
          </button>
        )}
      </div>
      {sources && (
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
