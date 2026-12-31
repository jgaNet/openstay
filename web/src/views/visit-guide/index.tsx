import { useEffect, useRef, useState } from 'preact/hooks';

import { TileMap } from '@web/components/molecules/TileMap';
import { onDoubleTap } from '@web/lib/doubleTap';
import { phrasing } from '@web/lib/narration';
import type { Tiles } from '@web/lib/tripView';
import { wayTo, type Point, type Routes } from '@web/lib/wayTo';
import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * A visit's guide, an MCP Apps view (ADR 239): the steps show_trip_visit_guide answers, in walking order, with the person's own
 * progress — finished, the one they are at, still to come — the history of the step opened, what to see and to know, its sources, and
 * a narration bar that reads the step aloud with the device's voice, and the route to the step opened, on foot when it is near.
 * Presentation only: starting, finishing a step and starting over
 * are tools of the server, called through the host, each answering the guide as it then is, which the view draws.
 */
interface Words extends ViewTexts {
  kicker: string;
  facts: (minutes: number, steps: number) => string;
  progress: string;
  of: (done: number, all: number) => string;
  next: string;
  start: string;
  resume: string;
  done: string;
  finished: string;
  again: string;
  see: string;
  know: string;
  sources: string;
  listen: string;
  pause: string;
  noVoice: string;
  minutes: (n: number) => string;
  refusedStep: string;
  stepMap: (title: string) => string;
  route: string;
  routeTo: (title: string) => string;
  notOpened: string;
  seeMap: string;
  seePhoto: string;
}

interface Step {
  id: string;
  title: string;
  history: string;
  whatToSee: string[];
  whatToKnow: string[];
  narration: string | null;
  minutes: number | null;
  location?: { lat: number; lng: number } | null;
  photo?: { url: string; credit: string; page: string | null } | null;
  /** The step told by Akoste's own voice (ADR 240): played in its place of the device's voice when it is there. */
  sound?: { url: string; seconds: number } | null;
  sourceIds: string[];
}

interface Source {
  id: string;
  title: string;
  publisher: string | null;
  url: string;
}

interface Answer {
  tripId: string;
  visitId: string;
  title: string;
  introduction: string | null;
  minutes: number;
  steps: Step[];
  sources: Source[];
  /** The visit's place: where a step that gives no point of its own is shown. */
  place?: { name: string; lat: number | null; lng: number | null } | null;
  /** The tiles the maps are drawn from (ADR 187), as the answer gives them. */
  map?: Tiles | null;
  /** Where a route to a step is asked, as the answer gives it: the view holds no address. */
  route?: Routes | null;
  progress: { currentStepId: string | null; completedStepIds: string[]; completedSteps: number };
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Le guide de la visite…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'À jour.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette demande',
    failed: 'Le guide n’a pas pu être lu.',
    cancelled: 'La demande a été annulée.',
    colon: ' : ',
    kicker: 'Guide de visite',
    facts: (minutes, steps) => `${minutes} min · ${steps} étape${steps > 1 ? 's' : ''} · Audio`,
    progress: 'Votre progression',
    of: (done, all) => `${done} sur ${all}`,
    next: 'Prochaine étape',
    start: 'Commencer la visite',
    resume: 'Reprendre',
    done: 'Étape terminée',
    finished: 'Visite terminée : bravo.',
    again: 'Recommencer',
    see: 'À voir',
    know: 'À savoir',
    sources: 'Sources',
    listen: 'Écouter la narration',
    pause: 'Pause',
    noVoice: 'Cet appareil ne lit pas à voix haute ici.',
    minutes: n => `${n} min`,
    refusedStep: 'Cette étape n’a pas pu être enregistrée.',
    stepMap: title => `La carte de l’étape : ${title}`,
    route: 'Itinéraire',
    routeTo: title => `Itinéraire vers ${title}`,
    notOpened: 'L’itinéraire ne s’est pas ouvert : réessayez.',
    seeMap: 'Voir la carte',
    seePhoto: 'Voir la photo',
  },
  en: {
    loading: 'The visit’s guide…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Up to date.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this request',
    failed: 'The guide could not be read.',
    cancelled: 'The request was cancelled.',
    colon: ': ',
    kicker: 'Visit guide',
    facts: (minutes, steps) => `${minutes} min · ${steps} step${steps > 1 ? 's' : ''} · Audio`,
    progress: 'Your progress',
    of: (done, all) => `${done} of ${all}`,
    next: 'Next step',
    start: 'Start the visit',
    resume: 'Resume',
    done: 'Step done',
    finished: 'Visit finished: well done.',
    again: 'Start over',
    see: 'What to see',
    know: 'Good to know',
    sources: 'Sources',
    listen: 'Listen to the narration',
    pause: 'Pause',
    noVoice: 'This device does not read aloud here.',
    minutes: n => `${n} min`,
    refusedStep: 'This step could not be saved.',
    stepMap: title => `The step’s map: ${title}`,
    route: 'Directions',
    routeTo: title => `Directions to ${title}`,
    notOpened: 'The directions did not open: try again.',
    seeMap: 'See the map',
    seePhoto: 'See the photo',
  },
};

const RATES = [1, 1.25, 1.5, 0.75];

/** How long the device is given to say where the person is before the route is opened without it. */
const POSITION_WAIT = 3000;

/** Where the person is, when the device and the frame's host let the view know it: read here, never sent anywhere. */
const whereAmI = (): Promise<Point | null> =>
  new Promise(resolve => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
    // A host that leaves the question unanswered must not hold the route back.
    const late = setTimeout(() => resolve(null), POSITION_WAIT + 500);
    const answer = (point: Point | null) => (clearTimeout(late), resolve(point));
    navigator.geolocation.getCurrentPosition(
      at => answer({ lat: at.coords.latitude, lng: at.coords.longitude }),
      () => answer(null),
      { timeout: POSITION_WAIT, maximumAge: 60000 },
    );
  });

function VisitGuide({ data, kit }: ViewProps<Answer, Words>) {
  const { t } = kit;
  const [guide, setGuide] = useState<Answer>(data);
  const [open, setOpen] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [rate, setRate] = useState(1);
  // The steps whose map is shown in the place of their photo: a step that has both shows one, and a double click the other.
  const [mapped, setMapped] = useState<Record<string, boolean>>({});
  const turn = useRef(0);
  useEffect(() => setGuide(data), [data]);
  const steps = Array.isArray(guide.steps) ? guide.steps : [];
  const progress = guide.progress ?? { currentStepId: null, completedStepIds: [], completedSteps: 0 };
  const done = new Set(progress.completedStepIds);
  const current = progress.currentStepId;
  const shown = steps.find(s => s.id === (open ?? current)) ?? steps.find(s => !done.has(s.id)) ?? steps[0];
  const finished = steps.length > 0 && progress.completedSteps === steps.length;
  const voice = typeof speechSynthesis !== 'undefined';
  // The sound of a step Akoste's voice told, in one element the view keeps (ADR 240).
  const player = useRef<HTMLAudioElement | null>(null);
  const hush = () => {
    if (voice) speechSynthesis.cancel();
    player.current?.pause();
  };
  useEffect(
    () => () => {
      turn.current++;
      hush();
    },
    [],
  );
  useEffect(() => {
    if (player.current) player.current.playbackRate = rate;
  }, [rate]);
  useEffect(() => kit.resized(), [guide, open, mapped]);

  const act = async (tool: string, args: Record<string, unknown> = {}) => {
    const answer = await kit.command<Answer>(tool, { tripId: guide.tripId, visitId: guide.visitId, ...args });
    if (answer.data && Array.isArray(answer.data.steps)) setGuide(answer.data);
    else kit.status(t.refusedStep);
  };
  const speak = (step: Step | undefined) => {
    hush();
    const mine = ++turn.current;
    if (speaking) return setSpeaking(false);
    if (step?.sound && typeof Audio !== 'undefined') return play(step, step.sound.url, mine);
    tell(step, mine);
  };
  // Akoste's voice: the step's sound; one that does not play leaves the step to the device's voice.
  const play = (step: Step, url: string, mine: number) => {
    const audio = (player.current ??= new Audio());
    audio.src = url;
    audio.playbackRate = rate;
    audio.onended = () => turn.current === mine && setSpeaking(false);
    audio.onerror = () => turn.current === mine && tell(step, mine);
    setSpeaking(true);
    audio.play().catch(() => turn.current === mine && tell(step, mine));
  };
  const tell = (step: Step | undefined, mine: number) => {
    if (!voice || !step) {
      setSpeaking(false);
      return kit.status(t.noVoice);
    }
    // Read in the pieces its writing asks for (ADR 239): the title, each paragraph, cut after an ellipsis, each with its pause;
    // a question said a little higher.
    const phrases = phrasing(step);
    const piece = (k: number) => {
      if (turn.current !== mine) return;
      if (k >= phrases.length) return setSpeaking(false);
      const said = new SpeechSynthesisUtterance(phrases[k].text);
      said.lang = kit.locale;
      said.rate = rate;
      said.pitch = phrases[k].asks ? 1.1 : 1;
      said.onend = () => setTimeout(() => piece(k + 1), k < phrases.length - 1 ? phrases[k].pause : 0);
      said.onerror = () => setSpeaking(false);
      speechSynthesis.speak(said);
    };
    setSpeaking(true);
    piece(0);
  };
  // A step's map: at its own point when a page gave it, else at the visit's place; none without tiles or a point.
  const tiles = guide.map && typeof guide.map.url === 'string' && guide.map.url.includes('{z}') ? guide.map : null;
  const visitPoint =
    guide.place && typeof guide.place.lat === 'number' && typeof guide.place.lng === 'number'
      ? { lat: guide.place.lat, lng: guide.place.lng }
      : null;
  const pointOf = (step: Step) => step.location ?? visitPoint;
  // The route to a step: to its point, else to the visit's place by its name; on foot when the person is near it (their position
  // when the device gives it, else the walk started says they are there).
  const routes =
    guide.route && typeof guide.route.url === 'string' && guide.route.url.includes('{to}') ? guide.route : null;
  const goalOf = (step: Step): Point | string | null =>
    routes ? (pointOf(step) ?? (guide.place?.name || null)) : null;
  const route = async (step: Step) => {
    const goal = goalOf(step);
    if (!routes || !goal) return;
    const onSite = !!current || progress.completedSteps > 0;
    const url = wayTo({ url: routes.url, onFoot: String(routes.onFoot ?? '') }, goal, await whereAmI(), onSite);
    if (!(await kit.openLink(url))) kit.status(t.notOpened);
  };
  const sourcesOf = (step: Step) => guide.sources.filter(s => step.sourceIds.includes(s.id));

  return (
    <>
      <p class="kicker">{t.kicker}</p>
      <h1>{guide.title}</h1>
      <p class="facts muted">{t.facts(guide.minutes, steps.length)}</p>
      {guide.introduction ? <p>{guide.introduction}</p> : null}
      <section class="progress" aria-label={t.progress}>
        <p>
          <span>{t.progress}</span>
          <strong>{t.of(progress.completedSteps, steps.length)}</strong>
        </p>
        <div
          class="bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={progress.completedSteps}
        >
          <span style={{ width: `${steps.length ? (100 * progress.completedSteps) / steps.length : 0}%` }} />
        </div>
      </section>
      {finished ? (
        <p class="notice" role="status">
          {t.finished}{' '}
          <button type="button" onClick={() => void act('reset_trip_visit_guide_progress')}>
            {t.again}
          </button>
        </p>
      ) : !current ? (
        <p>
          <button type="button" class="primary" onClick={() => void act('start_trip_visit_guide')}>
            {progress.completedSteps ? t.resume : t.start}
          </button>
        </p>
      ) : null}
      <ol class="steps">
        {steps.map((step, i) => {
          const isDone = done.has(step.id);
          const isCurrent = step.id === current;
          const isOpen = shown?.id === step.id;
          const photo = step.photo ? (
            <figure class="photo">
              <img src={step.photo.url} alt={step.title} loading="lazy" referrerpolicy="no-referrer" />
              <figcaption>{step.photo.credit}</figcaption>
            </figure>
          ) : null;
          const map =
            tiles && pointOf(step) ? (
              <TileMap
                tiles={tiles}
                label={t.stepMap(step.title)}
                points={[{ n: i + 1, label: step.title, kind: 'culture', ...pointOf(step)! }]}
              />
            ) : null;
          // A step with a photo and a map shows one at a time: a double click on it, or its button, shows the other.
          const both = !!photo && !!map;
          const onMap = !!mapped[step.id];
          const swap = () => setMapped(seen => ({ ...seen, [step.id]: !seen[step.id] }));
          return (
            <li class="step" data-done={String(isDone)} data-current={String(isCurrent)}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? '' : step.id)}>
                <span class="mark" aria-hidden="true">
                  {isDone ? '✓' : isCurrent ? '▶' : i + 1}
                </span>
                <span>
                  {isCurrent ? <span class="next">{t.next}</span> : null}
                  <h2>{step.title}</h2>
                </span>
                {step.minutes ? <small>{t.minutes(step.minutes)}</small> : <span />}
              </button>
              {isOpen ? (
                <div class="body">
                  {both ? (
                    <div class="pane" onClick={onDoubleTap(swap)}>
                      {onMap ? map : photo}
                      <button type="button" class="swap" onClick={swap}>
                        {onMap ? t.seePhoto : t.seeMap}
                      </button>
                    </div>
                  ) : (
                    <>
                      {photo}
                      {map}
                    </>
                  )}
                  <p>{step.history}</p>
                  {step.whatToSee.length ? (
                    <>
                      <h3>{t.see}</h3>
                      <ul>
                        {step.whatToSee.map(point => (
                          <li>{point}</li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  {step.whatToKnow.length ? (
                    <>
                      <h3>{t.know}</h3>
                      <ul>
                        {step.whatToKnow.map(point => (
                          <li>{point}</li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  {sourcesOf(step).length ? (
                    <p class="sources muted">
                      {t.sources}
                      {t.colon}
                      {sourcesOf(step).map((s, k) => (
                        <>
                          {k ? ', ' : ''}
                          <a href={s.url} onClick={e => (e.preventDefault(), void kit.openLink(s.url))}>
                            {s.publisher ?? s.title}
                          </a>
                        </>
                      ))}
                    </p>
                  ) : null}
                  {isDone && !goalOf(step) ? null : (
                    <div class="row">
                      {goalOf(step) ? (
                        <button type="button" aria-label={t.routeTo(step.title)} onClick={() => void route(step)}>
                          {t.route}
                        </button>
                      ) : null}
                      {isDone ? null : (
                        <button
                          type="button"
                          class="primary"
                          onClick={() => void act('complete_trip_visit_guide_step', { stepId: step.id })}
                        >
                          {t.done}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      <Toolbar />
      {shown ? (
        <div class="player">
          <button type="button" class="play" aria-label={speaking ? t.pause : t.listen} onClick={() => speak(shown)}>
            {speaking ? '❚❚' : '▶'}
          </button>
          <div>
            <strong>{shown.title}</strong>
            <small>{t.listen}</small>
          </div>
          <button type="button" class="rate" onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])}>
            {`${rate}×`}
          </button>
        </div>
      ) : null}
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-visit-guide',
  tool: 'get_trip_visit_guide',
  texts: TEXTS,
  argsOf: (data, input) =>
    data ? { tripId: data.tripId, visitId: data.visitId } : { tripId: input.tripId, visitId: input.visitId },
  isAnswer: answer => answer && Array.isArray(answer.steps),
  View: VisitGuide,
});
