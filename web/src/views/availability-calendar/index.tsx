import { useEffect, useState } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { NightsLegend } from '@web/components/molecules/NightsLegend';
import { NightsMonth } from '@web/components/organisms/NightsMonth';
import { addDays, at, between, firstOf } from '@web/lib/nights';

/**
 * Akoste's availability calendar, an MCP Apps view (ADR 135, ADR 232): the nights show_availability answers for a listing, month by
 * month, each free, taken, or blocked by an outside calendar, as Akoste says. Presentation only: the view decides no availability
 * and holds nothing; another month is read through the host (tools/call, the same tool with another range), and dates the person
 * picks are sent as their request in the conversation (ui/message), so that the model asks for a quote, which decides whether the
 * stay can be had. It reads no clock.
 */
interface Words extends ViewTexts {
  title: string;
  summary: (free: number, all: number) => string;
  free: string;
  taken: string;
  imported: string;
  legend: string;
  previous: string;
  next: string;
  day: (date: string, state: string) => string;
  checkIn: string;
  checkOut: string;
  pickIn: string;
  pickOut: string;
  notFree: string;
  picked: (from: string, to: string, nights: number) => string;
  blocked: string;
  ask: string;
  clear: string;
  request: (name: string | null, from: string, to: string) => string;
  asked: string;
  notAsked: string;
  note: string;
  empty: string;
}

interface Night {
  date: string;
  available: boolean;
  source?: string | null;
}

interface Answer {
  title?: string;
  items: Night[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement du calendrier…',
    refreshing: 'Lecture…',
    refresh: 'Actualiser',
    refreshed: 'Calendrier actualisé.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette lecture',
    failed: 'La lecture n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: 'Disponibilités',
    summary: (free, all) => `${free} nuit${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''} sur ${all}`,
    free: 'Libre',
    taken: 'Indisponible',
    imported: 'Bloquée par un calendrier extérieur',
    legend: 'Légende',
    previous: 'Mois précédent',
    next: 'Mois suivant',
    day: (date, state) => `${date}, ${state}`,
    checkIn: 'arrivée',
    checkOut: 'départ',
    pickIn: 'Choisissez une nuit libre pour l’arrivée.',
    pickOut: 'Choisissez le jour du départ.',
    notFree: 'Cette nuit n’est pas libre : choisissez-en une autre pour l’arrivée.',
    picked: (from, to, nights) => `Du ${from} au ${to}, ${nights} nuit${nights > 1 ? 's' : ''}.`,
    blocked: 'Ces dates comprennent une nuit qui n’est pas libre.',
    ask: 'Demander un devis pour ces dates',
    clear: 'Effacer',
    request: (name, from, to) =>
      `Fais-moi un devis ${name ? `pour « ${name} » ` : 'pour cette annonce '}du ${from} au ${to}.`,
    asked: 'Demande envoyée dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
    note: 'Le devis dit si le séjour peut être réservé, et à quel prix.',
    empty: 'Aucune nuit dans cette période.',
  },
  en: {
    loading: 'Loading the calendar…',
    refreshing: 'Reading…',
    refresh: 'Refresh',
    refreshed: 'Calendar refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this read',
    failed: 'The read did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: 'Availability',
    summary: (free, all) => `${free} free night${free > 1 ? 's' : ''} of ${all}`,
    free: 'Free',
    taken: 'Unavailable',
    imported: 'Blocked by an outside calendar',
    legend: 'Legend',
    previous: 'Previous month',
    next: 'Next month',
    day: (date, state) => `${date}, ${state}`,
    checkIn: 'check-in',
    checkOut: 'check-out',
    pickIn: 'Pick a free night to arrive.',
    pickOut: 'Pick the day you leave.',
    notFree: 'This night is not free: pick another one to arrive.',
    picked: (from, to, nights) => `${from} to ${to}, ${nights} night${nights > 1 ? 's' : ''}.`,
    blocked: 'These dates include a night that is not free.',
    ask: 'Ask for a quote for these dates',
    clear: 'Clear',
    request: (name, from, to) =>
      `Give me a quote ${name ? `for “${name}” ` : 'for this listing '}from ${from} to ${to}.`,
    asked: 'Request sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the request on.',
    note: 'The quote says whether the stay can be booked, and at what price.',
    empty: 'No night in this period.',
  },
};

type Pick = { checkIn: string | null; checkOut: string | null };
const NONE: Pick = { checkIn: null, checkOut: null };

function AvailabilityCalendar({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t } = kit;
  const lang = document.documentElement.lang || 'fr';
  const nights = Array.isArray(answer.items) ? answer.items : [];
  const byDate = new Map(nights.map(night => [night.date, night]));
  const stateOf = (night: Night | undefined) =>
    !night ? null : night.available ? 'free' : night.source === 'import' ? 'import' : 'taken';
  const words: Record<string, string> = { free: t.free, taken: t.taken, import: t.imported };
  const long = (date: string) => new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(at(date));
  const listingId = kit.input.listingId;

  // The dates picked, kept from one month to the next while the arrival is among the nights shown.
  const [kept, setPick] = useState<Pick>(NONE);
  const stale = Boolean(kept.checkIn && !byDate.has(kept.checkIn));
  if (stale) setPick(NONE);
  const { checkIn, checkOut } = stale ? NONE : kept;

  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
  }, [answer]);

  const picked = (date: string) => {
    if (date === checkIn || date === checkOut) return 'end';
    if (checkIn && checkOut && date > checkIn && date < checkOut) return 'between';
    return null;
  };
  const choose = (date: string) => {
    if (!checkIn || checkOut || date <= checkIn) {
      if (stateOf(byDate.get(date)) !== 'free') {
        kit.status(t.notFree);
        return;
      }
      setPick({ checkIn: date, checkOut: null });
    } else setPick({ checkIn, checkOut: date });
  };
  const labelOf = (date: string, state: string | null) =>
    t.day(
      long(date),
      [state ? words[state] : null, date === checkIn ? t.checkIn : null, date === checkOut ? t.checkOut : null]
        .filter(Boolean)
        .join(', '),
    );

  const firsts: string[] = [];
  if (nights.length)
    for (let first = firstOf(nights[0].date); first <= nights[nights.length - 1].date; first = firstOf(first, 1))
      firsts.push(first);
  const free = nights.filter(night => night.available).length;
  const ask = async () =>
    kit.status(
      (await kit.message(
        t.request(typeof answer.title === 'string' ? answer.title : null, long(checkIn!), long(checkOut!)),
        { listingId, checkIn, checkOut },
      ))
        ? t.asked
        : t.notAsked,
    );
  const go = (months: number) => () => {
    const first = firstOf(months < 0 ? nights[0].date : nights[nights.length - 1].date, months);
    void kit.read({ ...kit.input, from: first, to: firstOf(first, 1) });
  };
  const clear = () => setPick(NONE);

  const stay = checkIn && checkOut ? between(checkIn, checkOut) : 0;
  const unfree =
    stay > 0 &&
    Array.from({ length: stay }, (_, i) => byDate.get(addDays(checkIn!, i))).some(night => stateOf(night) !== 'free');

  return (
    <>
      <h1>{t.title}</h1>
      {nights.length ? (
        <p class="muted" id="summary">
          {t.summary(free, nights.length)}
        </p>
      ) : null}
      {nights.length ? (
        <div class="nav-months">
          <button type="button" id="previous" onClick={go(-1)}>
            {`‹ ${t.previous}`}
          </button>
          <button type="button" id="next" onClick={go(1)}>
            {`${t.next} ›`}
          </button>
        </div>
      ) : null}
      {nights.length ? (
        <div class="months">
          {firsts.map(first => (
            <NightsMonth
              key={first}
              first={first}
              locale={lang}
              stateOf={date => stateOf(byDate.get(date))}
              covered={date => byDate.has(date)}
              pickable={date => Boolean(checkIn && !checkOut && date > checkIn)}
              picked={picked}
              labelOf={labelOf}
              onPick={choose}
            />
          ))}
        </div>
      ) : (
        <p class="notice warn" role="status">
          {t.empty}
        </p>
      )}
      <NightsLegend
        label={t.legend}
        kinds={[
          ['free', t.free],
          ['taken', t.taken],
          ['import', t.imported],
        ]}
      />
      {listingId && nights.length ? (
        <div class="pick">
          <p id="picked">
            {checkIn && checkOut ? t.picked(long(checkIn), long(checkOut), stay) : checkIn ? t.pickOut : t.pickIn}
          </p>
          {unfree ? (
            <p class="notice warn" role="status">
              {t.blocked}
            </p>
          ) : null}
          {checkIn && checkOut && !unfree ? (
            <div class="row">
              <button type="button" data-action="quote" onClick={() => void ask()}>
                {t.ask}
              </button>
              <button type="button" onClick={clear}>
                {t.clear}
              </button>
            </div>
          ) : checkIn ? (
            <button type="button" onClick={clear}>
              {t.clear}
            </button>
          ) : null}
          <p class="muted">{t.note}</p>
        </div>
      ) : null}
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-availability-calendar',
  tool: 'show_availability',
  texts: TEXTS,
  // The same nights again: the listing and the range the view shows.
  argsOf: (_answer, input) => (input.listingId && input.from && input.to ? { ...input } : null),
  isAnswer: answer => answer && Array.isArray(answer.items),
  View: AvailabilityCalendar,
});
