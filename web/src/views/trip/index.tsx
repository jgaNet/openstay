import { useEffect } from 'preact/hooks';

import { TripNights } from '@web/components/molecules/TripNights';
import { TripAgendaBeside } from '@web/components/organisms/TripAgendaBeside';
import { isBooked, TripJourney, TripLeg, within } from '@web/components/organisms/TripLeg';
import { TripNowCard } from '@web/components/organisms/TripNowCard';
import { TripVisitDays } from '@web/components/organisms/TripVisitDays';
import { httpLink } from '@web/lib/agenda';
import { shortDay, type PlannedTrip, type TripHost, type TripWords } from '@web/lib/tripView';
import { akosteView, type ViewProps } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * A trip, an MCP Apps view (ADR 135, ADR 171, ADR 179, ADR 232): the stages plan_trip answers, one after the other, as a calendar
 * of the trip's nights, each night the colour of its stage, then each stage with its dates, how far its search was widened and
 * the accommodations free on its dates, each with the full price of the stay there. Presentation only: it ranks nothing and
 * decides nothing; the advice is the assistant's, in the conversation. Quoting a stay is the person's request sent in the
 * conversation (ui/message). The day is the server's (the answer's `today`), never the device's.
 */
const TEXTS: { fr: TripWords; en: TripWords } = {
  fr: {
    locale: 'fr-FR',
    loading: 'Préparation du voyage…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Voyage actualisé.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé ce voyage',
    failed: 'Le voyage n’a pas abouti.',
    cancelled: 'Le voyage a été annulé.',
    colon: ' : ',
    photoMissing: 'Photo indisponible',
    noCover: 'Pas encore de photo',
    coverOf: 'Photo de couverture',
    title: 'Votre voyage',
    calendar: 'Les nuits du voyage',
    agenda: 'Mon calendrier sur ces dates',
    agendaNote: 'Ce que vous avez gardé pour vous, hors de ce voyage : associez-le pour le partager avec le groupe.',
    agendaEmpty: 'Rien d’autre dans votre calendrier sur ces dates.',
    agendaAttach: 'Associer au voyage',
    agendaAttached: title => `Associé au voyage : ${title}. Actualisez pour le voir dans son étape.`,
    agendaRefused: error => `Akoste a refusé : ${error}`,
    agendaOtherTrip: name => `Voyage : ${name}`,
    agendaOverlap: 'Chevauche',
    journey: 'L’itinéraire du voyage',
    journeyRoute: n => `Itinéraire complet · ${n} étapes`,
    journeyMap: names => `Carte du voyage : ${names.join(', ')}`,
    trip: (from, to, nights, stages) =>
      `Du ${from} au ${to} · ${nights} nuit${nights > 1 ? 's' : ''} · ${stages} étape${stages > 1 ? 's' : ''}`,
    cheapest: total => `À partir de ${total} pour tout le séjour`,
    incomplete:
      'Une étape n’a pas encore d’hébergement libre : changez ses dates, son lieu ou élargissez la recherche.',
    weekdays: ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'],
    stage: (n, label) => `Étape ${n} · ${label}`,
    dates: (from, to, nights) => `Du ${from} au ${to} (${nights} nuit${nights > 1 ? 's' : ''})`,
    none: 'Aucun hébergement libre à ces dates.',
    widenedKm: km => `Rien à proximité : recherche élargie à ${km} km.`,
    widenedArea: 'Rien dans la zone : zone élargie.',
    noRating: 'Pas encore d’avis',
    quote: 'Demander un devis',
    ask: (title, from, to) => `Fais-moi un devis pour « ${title} » du ${from} au ${to}`,
    asked: 'Demande envoyée.',
    notAsked: 'La demande n’a pas pu être envoyée dans la conversation.',
    booked: title => `Réservé${title ? ` : ${title}` : ''}`,
    bookedElsewhere: name => `Réservé ailleurs${name ? ` : ${name}` : ''}`,
    resaNeeded: 'À réserver',
    resaBooked: ref => `Réservé${ref ? ` · ${ref}` : ''}`,
    bookingCancelled: 'La réservation de cette étape a été annulée : choisissez un autre hébergement.',
    visits: 'À visiter',
    otherVisits: 'Autres visites du voyage',
    keep: 'Garder ce voyage',
    keepAsk: 'Garde ce voyage dans mes voyages, pour le partager avec mon groupe.',
    nowTitle: 'Maintenant',
    nowAt: (day, time) => (time ? `${day} · ${time}` : day),
    skies: {
      clear: 'Ciel dégagé',
      partlyCloudy: 'Partiellement nuageux',
      cloudy: 'Nuageux',
      fog: 'Brouillard',
      drizzle: 'Bruine',
      rain: 'Pluie',
      freezingRain: 'Pluie verglaçante',
      snow: 'Neige',
      showers: 'Averses',
      snowShowers: 'Averses de neige',
      thunderstorm: 'Orage',
    },
    range: (min, max) => `${min}–${max} °C`,
    sunrise: 'Lever du soleil',
    sunset: 'Coucher du soleil',
    rainChance: p => `pluie ${p} %`,
    weatherAt: place => `Météo à ${place}`,
    weatherMissing: 'Météo indisponible pour le moment.',
    toSettle: 'À régler',
    payDue: (title, amount, by) => `Payer «\u00a0${title}\u00a0»\u00a0: ${amount}${by ? `, avant ${by}` : ''}`,
    pay: 'Payer',
    payAsk: title => `Je veux payer la réservation de «\u00a0${title}\u00a0».`,
    unread: (n, title) =>
      `${n} message${n > 1 ? 's' : ''} non lu${n > 1 ? 's' : ''} de l’hôte de «\u00a0${title}\u00a0»`,
    read: 'Lire',
    readAsk: title => `Montre-moi les messages de l’hôte de «\u00a0${title}\u00a0».`,
    replyAsk: title => `Aide-moi à répondre à l’hôte de «\u00a0${title}\u00a0».`,
    reply: 'Répondre',
    hide: 'Masquer',
    host: 'L’hôte',
    you: 'Vous',
    noMessages: 'Aucun message.',
    all: n => `Voir tout le voyage (${n} étape${n > 1 ? 's' : ''})`,
    pip: 'Garder à l’écran',
    toBook: (title, time) => `Réserver «\u00a0${title}\u00a0»${time ? ` (${time})` : ''}`,
    book: 'Réserver',
    bookAsk: (title, day) =>
      `La visite «\u00a0${title}\u00a0» du ${day} est à réserver : aide-moi à la réserver, puis note-la comme réservée.`,
    problem: {
      nightsWithoutStage: day => `Pas d’hébergement à partir du ${day}`,
      stageNotBooked: (day, place) => `Hébergement à réserver à ${place} (${day})`,
      bookingCancelled: (day, place) => `Réservation annulée à ${place} (${day})`,
      bookingAwaitingHost: (day, place) => `Réservation à ${place} en attente de l’hôte (${day})`,
    },
    tonight: 'Ce soir',
    tomorrow: 'Demain',
    arrivesFrom: time => `Arrivée à partir de ${time}`,
    instructions: 'Instructions d’arrivée',
    tips: 'Les bons plans de l’hôte',
    confirm: 'Confirmer mon arrivée',
    confirmAsk: title => `Je suis arrivé : confirme mon arrivée pour la réservation de «\u00a0${title}\u00a0».`,
    leaving: (title, time) => `Départ de «\u00a0${title}\u00a0»${time ? ` avant ${time}` : ' aujourd’hui'}`,
    leavingTitle: 'Départ',
    program: 'Programme du jour',
    nothingLeft: 'Plus rien de prévu aujourd’hui.',
    dayRound: 'Itinéraire de la journée',
    toNext: place => `Route vers ${place}`,
    now: 'Que faire maintenant ?',
    nowAsk: (name, today, where, titles) =>
      `Que faire maintenant ? Nous sommes le ${today}, ${where ? `à l’étape ${where.n} de mon voyage « ${name} » (${where.label})` : `pendant mon voyage « ${name} »`}. ${titles.length ? `Au programme aujourd’hui : ${titles.join(', ')}.` : 'Rien n’est prévu aujourd’hui.'} Propose-moi quoi faire à partir de maintenant, selon l’heure et le temps qu’il fait, avec l’itinéraire pour y aller.`,
    prepareAsk: (name, from, to) =>
      `Que faire maintenant pour préparer mon voyage « ${name} », du ${from} au ${to} ? Dis-moi ce qu’il reste à réserver ou à prévoir, étape par étape.`,
    keepNote: 'Vous le retrouverez dans vos voyages sur Akoste, à partager avec votre groupe.',
    visitsOn: n => `${n} visite${n > 1 ? 's' : ''}`,
    allDay: 'Journée',
    route: 'Itinéraire',
    routeFrom: place => `Itinéraire depuis ${place}`,
    routeTo: place => `Itinéraire jusqu’à ${place}`,
    notOpened: 'Le lien ne s’est pas ouvert : réessayez.',
    dayRoute: 'Itinéraire du jour',
    dayMap: names => `Carte du jour : ${names.join(', ')}`,
    stageMore: 'Détails de l’étape et itinéraire',
    stageAsk: (n, label, from, to, previous, titles) =>
      `Détaille l’étape ${n} de mon voyage, ${label}, du ${from} au ${to} : l’itinéraire ${previous ? `depuis ${previous}` : 'pour y arriver'} (le trajet, sa durée, ce qu’il y a à voir en chemin), puis ${titles.length ? `chaque visite prévue en détail (${titles.join(', ')})` : 'ce qu’il y a à voir et à faire sur place'}, avec des conseils pratiques.`,
    visitMore: title => `Détails de « ${title} »`,
    visitAsk: (title, place, day, time) =>
      `Parle-moi en détail de « ${title} »${place ? ` (${place})` : ''}, prévu le ${day}${time ? ` à ${time}` : ''} : ce qu’on y fait, combien de temps prévoir, comment y aller depuis l’hébergement de l’étape, et des conseils pratiques.`,
    kinds: {
      meal: 'Repas',
      walk: 'Balade',
      culture: 'Culture',
      nature: 'Nature',
      activity: 'Activité',
      shopping: 'Marché et boutiques',
      transport: 'Trajet',
      other: 'Autre',
    },
    minutes: m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}` : `${m} min`),
  },
  en: {
    locale: 'en-GB',
    loading: 'Planning the trip…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Trip refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this trip',
    failed: 'The trip did not complete.',
    cancelled: 'The trip was cancelled.',
    colon: ': ',
    photoMissing: 'Photo unavailable',
    noCover: 'No photo yet',
    coverOf: 'Cover photo',
    title: 'Your trip',
    calendar: 'The trip’s nights',
    agenda: 'My calendar on these dates',
    agendaNote: 'What you kept for yourself, outside this trip: add it to share it with the group.',
    agendaEmpty: 'Nothing else in your calendar on these dates.',
    agendaAttach: 'Add to the trip',
    agendaAttached: title => `Added to the trip: ${title}. Refresh to see it in its stage.`,
    agendaRefused: error => `Akoste refused: ${error}`,
    agendaOtherTrip: name => `Trip: ${name}`,
    agendaOverlap: 'Overlaps',
    journey: 'The trip’s route',
    journeyRoute: n => `Whole route · ${n} stages`,
    journeyMap: names => `The trip’s map: ${names.join(', ')}`,
    trip: (from, to, nights, stages) =>
      `${from} to ${to} · ${nights} night${nights > 1 ? 's' : ''} · ${stages} stage${stages > 1 ? 's' : ''}`,
    cheapest: total => `From ${total} for the whole trip`,
    incomplete: 'A stage has no free accommodation yet: change its dates or its place, or widen the search.',
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    stage: (n, label) => `Stage ${n} · ${label}`,
    dates: (from, to, nights) => `${from} to ${to} (${nights} night${nights > 1 ? 's' : ''})`,
    none: 'No accommodation free on these dates.',
    widenedKm: km => `Nothing nearby: search widened to ${km} km.`,
    widenedArea: 'Nothing in the area: area widened.',
    noRating: 'No reviews yet',
    quote: 'Ask for a quote',
    ask: (title, from, to) => `Quote “${title}” from ${from} to ${to}`,
    asked: 'Request sent.',
    notAsked: 'The request could not be sent in the conversation.',
    booked: title => `Booked${title ? `: ${title}` : ''}`,
    bookedElsewhere: name => `Booked elsewhere${name ? `: ${name}` : ''}`,
    resaNeeded: 'To book',
    resaBooked: ref => `Booked${ref ? ` · ${ref}` : ''}`,
    bookingCancelled: 'This stage’s booking was cancelled: choose another place to stay.',
    visits: 'To visit',
    otherVisits: 'The trip’s other visits',
    keep: 'Keep this trip',
    keepAsk: 'Keep this trip in my trips, to share it with my group.',
    nowTitle: 'Now',
    nowAt: (day, time) => (time ? `${day} · ${time}` : day),
    skies: {
      clear: 'Clear sky',
      partlyCloudy: 'Partly cloudy',
      cloudy: 'Cloudy',
      fog: 'Fog',
      drizzle: 'Drizzle',
      rain: 'Rain',
      freezingRain: 'Freezing rain',
      snow: 'Snow',
      showers: 'Showers',
      snowShowers: 'Snow showers',
      thunderstorm: 'Thunderstorm',
    },
    range: (min, max) => `${min}–${max} °C`,
    sunrise: 'Sunrise',
    sunset: 'Sunset',
    rainChance: p => `rain ${p}%`,
    weatherAt: place => `Weather in ${place}`,
    weatherMissing: 'No weather for now.',
    toSettle: 'To settle',
    payDue: (title, amount, by) => `Pay “${title}”: ${amount}${by ? `, by ${by}` : ''}`,
    pay: 'Pay',
    payAsk: title => `I want to pay the booking of “${title}”.`,
    unread: (n, title) => `${n} unread message${n > 1 ? 's' : ''} from the host of “${title}”`,
    read: 'Read',
    readAsk: title => `Show me the messages from the host of “${title}”.`,
    replyAsk: title => `Help me answer the host of “${title}”.`,
    reply: 'Reply',
    hide: 'Hide',
    host: 'The host',
    you: 'You',
    noMessages: 'No messages.',
    all: n => `See the whole trip (${n} stage${n > 1 ? 's' : ''})`,
    pip: 'Keep on screen',
    toBook: (title, time) => `Book “${title}”${time ? ` (${time})` : ''}`,
    book: 'Book',
    bookAsk: (title, day) =>
      `The visit “${title}” on ${day} is still to book: help me book it, then mark it as booked.`,
    problem: {
      nightsWithoutStage: day => `Nowhere to sleep from ${day}`,
      stageNotBooked: (day, place) => `A place to stay to book in ${place} (${day})`,
      bookingCancelled: (day, place) => `Booking cancelled in ${place} (${day})`,
      bookingAwaitingHost: (day, place) => `Booking in ${place} awaiting the host (${day})`,
    },
    tonight: 'Tonight',
    tomorrow: 'Tomorrow',
    arrivesFrom: time => `Arrival from ${time}`,
    instructions: 'Arrival instructions',
    tips: 'The host’s local tips',
    confirm: 'Confirm my arrival',
    confirmAsk: title => `I have arrived: confirm my arrival for the booking of “${title}”.`,
    leaving: (title, time) => `Leave “${title}”${time ? ` by ${time}` : ' today'}`,
    leavingTitle: 'Departure',
    program: 'Today’s plan',
    nothingLeft: 'Nothing else planned today.',
    dayRound: 'The day’s route',
    toNext: place => `Route to ${place}`,
    now: 'What to do now?',
    nowAsk: (name, today, where, titles) =>
      `What should I do now? Today is ${today}, ${where ? `at stage ${where.n} of my trip “${name}” (${where.label})` : `during my trip “${name}”`}. ${titles.length ? `Planned today: ${titles.join(', ')}.` : 'Nothing is planned today.'} Suggest what to do from now on, given the time and the weather, with the route to get there.`,
    prepareAsk: (name, from, to) =>
      `What should I do now to prepare my trip “${name}”, from ${from} to ${to}? Tell me what is left to book or plan, stage by stage.`,
    keepNote: 'You will find it in your trips on Akoste, to share with your group.',
    visitsOn: n => `${n} visit${n > 1 ? 's' : ''}`,
    allDay: 'Any time',
    route: 'Route',
    routeFrom: place => `Route from ${place}`,
    routeTo: place => `Route to ${place}`,
    notOpened: 'The link did not open: try again.',
    dayRoute: 'The day’s route',
    dayMap: names => `The day’s map: ${names.join(', ')}`,
    stageMore: 'Stage details and route',
    stageAsk: (n, label, from, to, previous, titles) =>
      `Tell me about stage ${n} of my trip, ${label}, from ${from} to ${to}: the route ${previous ? `from ${previous}` : 'to get there'} (the journey, how long it takes, what to see on the way), then ${titles.length ? `each planned visit in detail (${titles.join(', ')})` : 'what to see and do there'}, with practical tips.`,
    visitMore: title => `Details of “${title}”`,
    visitAsk: (title, place, day, time) =>
      `Tell me about “${title}”${place ? ` (${place})` : ''} in detail, planned on ${day}${time ? ` at ${time}` : ''}: what to do there, how long to allow, how to get there from the stage’s accommodation, and practical tips.`,
    kinds: {
      meal: 'Meal',
      walk: 'Walk',
      culture: 'Culture',
      nature: 'Nature',
      activity: 'Activity',
      shopping: 'Market and shops',
      transport: 'Journey',
      other: 'Other',
    },
    minutes: m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}` : `${m} min`),
  },
};

function Trip({ data: trip, kit, refreshed }: ViewProps<PlannedTrip, TripWords>) {
  const { t } = kit;
  const long = (day: string) => shortDay(day, t.locale);
  const host: TripHost = {
    t,
    long,
    money: kit.money,
    score: kit.score,
    ask: async (text, context) => kit.status((await kit.message(text, context)) ? t.asked : t.notAsked),
    // A route the answer gives, opened by the host; an address that is not the web's is not one.
    open: async url => {
      if (!httpLink(url) || !(await kit.openLink(url))) kit.status(t.notOpened);
    },
    call: kit.call,
    command: kit.command,
    status: kit.status,
    remember: kit.remember,
    state: kit.state,
    displayMode: kit.displayMode,
    displayModes: kit.displayModes,
    fullscreen: kit.fullscreen,
  };
  const stages = Array.isArray(trip.stages) ? trip.stages : [];
  // A kept trip's visits (ADR 179): each under the stage whose days hold it, the rest after the stages.
  const visits = (Array.isArray(trip.visits) ? trip.visits : [])
    .filter(visit => visit && typeof visit.day === 'string')
    .sort((a, b) => (a.day + (a.time || '')).localeCompare(b.day + (b.time || '')));
  const onDay = (day: string) => visits.filter(visit => visit.day === day).length;
  // The tiles' address as the answer gives it; the frame's policy decides whether its images load.
  const tiles = trip.map && typeof trip.map.url === 'string' && trip.map.url.includes('{z}') ? trip.map : null;
  const days = Array.isArray(trip.days) ? trip.days : [];
  const pip = kit.displayMode === 'pip' && !!trip.now;
  // In its place in the conversation, where the host offers the full screen, the card, the calendar and the way to the rest: the
  // whole trip reads in full screen, not in a long scroll.
  const compact = !pip && kit.displayMode === 'inline' && kit.displayModes.includes('fullscreen') && stages.length > 1;
  const whole = !pip && !compact;
  useEffect(() => {
    if (refreshed && whole) kit.status(t.refreshed!);
  }, [trip]);

  // In picture in picture, the « Maintenant » card alone.
  if (pip)
    return (
      <>
        <TripNowCard now={trip.now!} host={host} />
        <Toolbar />
      </>
    );

  const title = <h1>{trip.trip && trip.trip.name ? trip.trip.name : t.title}</h1>;
  const summary = trip.start ? (
    <p class="summary">{t.trip(long(trip.start), long(trip.end!), Number(trip.nights), stages.length)}</p>
  ) : null;
  const complete = stages.every(stage => isBooked(stage) || (Array.isArray(stage.options) && stage.options.length));
  const incomplete = complete ? null : (
    <p class="notice warn" role="status">
      {t.incomplete}
    </p>
  );
  // What to do now (ADR 188): the trip's « now » as a card when plan_trip answers one, then the question asked in the conversation
  // with the trip's context — during the trip, the day's stage and programme; before it, what is left to prepare.
  const now = trip.now ? <TripNowCard now={trip.now} host={host} /> : null;
  const nowButton =
    trip.trip && typeof trip.today === 'string' && trip.end && trip.today <= trip.end ? (
      <p class="now">
        <button
          type="button"
          data-now=""
          onClick={() => {
            const today = trip.today!;
            const index = stages.findIndex(stage => stage.checkIn <= today && today < stage.checkOut);
            void host.ask(
              today < trip.start!
                ? t.prepareAsk(trip.trip!.name, long(trip.start!), long(trip.end!))
                : t.nowAsk(
                    trip.trip!.name,
                    long(today),
                    index >= 0 ? { n: index + 1, label: stages[index].label } : null,
                    visits
                      .filter(visit => visit.day === today)
                      .map(visit => (visit.time ? `${visit.time} ${visit.title}` : visit.title)),
                  ),
            );
          }}
        >
          {t.now}
        </button>
      </p>
    ) : null;
  const calendar = (
    <TripNights
      stages={stages}
      weekdays={t.weekdays}
      label={t.calendar}
      long={long}
      visitsOn={day => (onDay(day) ? t.visitsOn(onDay(day)) : null)}
    />
  );

  if (compact)
    return (
      <>
        {title}
        {summary}
        {incomplete}
        {now}
        {nowButton}
        {calendar}
        <p class="all">
          <button type="button" data-all="" onClick={() => void kit.fullscreen('fullscreen')}>
            {t.all(stages.length)}
          </button>
        </p>
        <Toolbar />
      </>
    );

  const elsewhere = visits.filter(visit => !stages.some(stage => within(stage)(visit)));
  return (
    <>
      {title}
      {summary}
      {trip.cheapest ? (
        <p class="total">{t.cheapest(kit.money(Number(trip.cheapest.total), trip.cheapest.currency))}</p>
      ) : null}
      {incomplete}
      {now}
      {nowButton}
      {calendar}
      <TripAgendaBeside trip={trip} host={host} />
      <TripJourney trip={trip} tiles={tiles} host={host} />
      {stages.map((stage, index) => (
        <TripLeg stage={stage} index={index} stages={stages} visits={visits} days={days} tiles={tiles} host={host} />
      ))}
      {elsewhere.length ? (
        <section class="leg">
          <h2>{t.otherVisits}</h2>
          <TripVisitDays visits={elsewhere} days={days} tiles={tiles} host={host} />
        </section>
      ) : null}
      {/* A trip planned and not kept yet: keeping it is asked in the conversation, where the person agrees (ADR 179). */}
      {trip.keep && !trip.trip ? (
        <p class="keep">
          <button type="button" onClick={() => void host.ask(t.keepAsk)}>
            {t.keep}
          </button>
          <span class="muted">{t.keepNote}</span>
        </p>
      ) : null}
      <Toolbar />
    </>
  );
}

akosteView<PlannedTrip, TripWords>({
  appName: 'akoste-trip',
  tool: 'plan_trip',
  texts: TEXTS,
  argsOf: (_answer, input) => ({ ...input }),
  isAnswer: answer => answer && Array.isArray(answer.stages),
  View: Trip,
});
