/**
 * The words of the traveller's dashboard (today/), in French and in English: what its components say, with the numbers, places and
 * days they are given. What the document itself writes (its title, its lede) is the page's COPY; the refusals of the API are the
 * document's dictionary (`words().errors`).
 */
import { lang } from '@web/lib/akoste';
import type { Countdown, TodoKind } from '@web/lib/travellerToday';

const n = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

const FR = {
  loading: 'Votre voyage se charge…',
  failed: 'Votre voyage n’a pas pu être lu. Réessayez dans un instant.',
  tabsLabel: 'Parties du tableau de bord',
  tabs: {
    today: 'Aujourd’hui',
    trip: 'Voyage',
    todayWith: (count: number) => (count ? `Aujourd’hui · ${count} à faire` : 'Aujourd’hui'),
    memories: 'Souvenirs',
    messages: (count: number) => (count ? `Messages · ${count}` : 'Messages'),
  },
  wanderHere: {
    title: 'Flâner là où vous êtes',
    text: 'Ce qu’il y a à faire autour de vous aujourd’hui, des événements aux lieux à voir.',
    go: 'Flâner autour de moi',
    walk: 'Ou se balader en musique, guidé lieu après lieu →',
    denied: 'Votre position n’est pas disponible : cherchez un lieu par son nom.',
    outingsTitle: 'Les sorties autour de vous',
    sightsTitle: 'À visiter autour de vous',
    menuTitle: 'Flâner autour de vous',
    linkHint: 'Collez son adresse et donnez-lui un nom : elle va dans votre agenda, aujourd’hui.',
    linkSend: 'Ajouter à mon agenda',
    loading: 'On cherche ce qu’il y a à faire autour de vous…',
    emptyEvents: 'Rien de prévu autour de vous aujourd’hui.',
    empty: 'Rien à proposer autour de vous aujourd’hui.',
    end: 'C’est tout autour de vous.',
    again: 'Revoir ce que j’ai passé',
    wider: 'Chercher plus loin',
    keepOf: 'Garder « {title} » dans mon agenda',
    kept: 'Dans votre agenda : {title}, le {day}.',
  },
  noTrip: {
    title: 'Aucun voyage en cours ni à venir',
    text: 'Préparez le prochain : ses étapes, où dormir, ce qu’il y a à faire, avec votre groupe.',
    search: 'Chercher un logement',
    past: 'Mes voyages passés',
    form: { title: 'Nouveau voyage', name: 'Nom du voyage', from: 'Du', to: 'Au', submit: 'Créer le voyage' },
  },
  countdown: (c: Countdown): string =>
    c.kind === 'today'
      ? 'C’est parti\u202f!'
      : c.kind === 'tomorrow'
        ? 'Demain, on part\u202f!'
        : c.kind === 'in'
          ? `Plus que ${c.days} jours`
          : c.kind === 'day'
            ? `Jour ${c.day} sur ${c.of}`
            : 'Voyage terminé',
  nights: (count: number) => n(count, 'nuit', 'nuits'),
  stages: (count: number) => n(count, 'étape', 'étapes'),
  travellers: (count: number) => n(count, 'voyageur', 'voyageurs'),
  groupOf: (names: string) => `Le groupe : ${names}`,
  someone: 'Quelqu’un',
  invite: 'Inviter',
  inviteCopied: 'Lien d’invitation copié : envoyez-le à qui vient avec vous.',
  inviteFailed: 'Le lien n’a pas pu être copié : ouvrez le voyage pour le partager.',
  inviteText: (trip: string) => `Rejoignez le voyage « ${trip} » sur Akoste`,
  stageLabel: 'Les étapes',
  state: {
    paid: 'Payée',
    toPay: (due: string | null) => (due ? `À payer avant le ${due}` : 'À payer'),
    action: 'Paiement à confirmer',
    paying: 'Paiement en cours',
    requested: 'En attente de l’hôte',
    booked: 'Réservée',
    bookedByCompanion: 'Réservée par un compagnon',
    elsewhere: 'Réservé ailleurs, suivi ici',
    cancelled: 'Réservation annulée',
    none: 'Pas encore de logement',
  },
  findStay: 'Trouver un logement',
  leg: (from: string, to: string, day: string) => `Prochain trajet, ${day} : ${from} → ${to}`,
  firstLeg: (to: string, day: string) => `Prochain trajet, ${day} : jusqu’à ${to}`,
  firstLegFacts: 'Le chemin depuis là où vous êtes.',
  firstLegFrom: (from: string, to: string, day: string) => `Prochain trajet, ${day} : de ${from} à ${to}`,
  firstLegFromFacts: 'Depuis votre ville de départ.',
  setOffAt: (time: string) => `départ à ${time}`,
  journeyThere: (to: string) => `En route pour ${to}`,
  journeyBack: (to: string | null) => (to ? `Retour à ${to}` : 'Le retour'),
  journeyFrom: (from: string) => `Depuis ${from}`,
  journeyMove: (from: string, to: string) => `${from} → ${to}`,
  modes: {
    car: 'Voiture',
    train: 'Train',
    plane: 'Avion',
    bus: 'Bus',
    boat: 'Bateau',
    bike: 'Vélo',
    walk: 'À pied',
  } as Record<string, string>,
  legFacts: (km: number | null, minutes: number | null, mode: string, estimated: boolean) =>
    [
      km !== null ? `${Math.round(km)} km` : null,
      minutes !== null ? `environ ${duration(minutes, 'fr')} ${MODES.fr[mode] ?? ''}`.trim() : null,
      estimated ? 'estimé à vol d’oiseau' : null,
    ]
      .filter(Boolean)
      .join(' · '),
  route: 'Itinéraire',
  walkFrom: (minutes: number) => `≈ ${minutes} min à pied`,
  routeWalking: 'Itinéraire à pied',
  // A reminder before a visit at a time (the storm visit-reminders): an alarm in the member's own calendar of the trip.
  reminder: (minutes: number | null) =>
    minutes ? `Rappel ${minutes === 60 ? '1 h' : `${minutes} min`} avant` : 'Rappel',
  reminderChoices: [
    ['', 'Aucun rappel'],
    ['15', '15 min avant'],
    ['30', '30 min avant'],
    ['60', '1 h avant'],
  ] as [string, string][],
  reminderSaved: 'Rappel enregistré : il sonne dans l’agenda du voyage ajouté à ton téléphone.',
  reminderRemoved: 'Rappel retiré.',
  routeTo: (place: string) => `Itinéraire vers ${place}`,
  calendar: 'Ajouter à mon agenda',
  subscribe: 'S’abonner (Apple, Outlook…)',
  google: 'Google Agenda',
  calendarHint: 'Le voyage s’ajoute à votre agenda et s’y met à jour.',
  openTrip: 'Préparer le voyage',
  editTrip: 'Modifier le voyage',
  tripSettings: 'Gérer le voyage',
  changeStart: 'Changer le début du voyage',
  changeEnd: 'Changer la fin du voyage',
  datesChanged: 'Dates du voyage changées.',
  nextTrip: {
    title: 'La prochaine escapade',
    none: 'Et après ?',
    start: 'Préparer un nouveau voyage',
  },
  due: 'Avant tout',
  payTitle: (place: string) => `Payer ${place}`,
  payDetail: (amount: string, due: string | null) =>
    due
      ? `${amount} avant le ${due} : sans paiement, la réservation tombe et les nuits se libèrent.`
      : `${amount} : sans paiement, la réservation tombe et les nuits se libèrent.`,
  payAction: (place: string) => `Votre banque demande de confirmer le paiement de ${place}.`,
  pay: (amount: string) => `Payer ${amount}`,
  continuePay: 'Continuer le paiement',
  sleepTitle: (place: string) => `Trouver où dormir à ${place}`,
  sleepDetail: (day: string) => `À partir du ${day}, aucun logement n’est réservé pour cette étape.`,
  search: 'Chercher',
  arrivalTitle: (place: string) => `Votre arrivée à ${place}`,
  prepareArrival: (place: string) => `Préparer votre arrivée à ${place}`,
  tomorrow: 'Demain',
  visitsPlanned: (count: number) => n(count, 'visite prévue', 'visites prévues'),
  seeStage: 'Voir dans le voyage',
  seeNextDay: 'Voir le prochain jour',
  seeNextStage: 'Voir la prochaine étape',
  seeNextTrip: 'Voir le prochain voyage',
  freeDay: 'Journée libre',
  stayTitle: (place: string) => `Votre séjour à ${place}`,
  arrive: 'Arrivée',
  arriveFrom: (time: string) => `à partir de ${time}`,
  leaveStay: 'Départ du logement',
  arriveStay: 'Arrivée au logement',
  visitDone: 'Fait',
  visitUndone: 'Pas encore fait',
  holdToMark: 'Maintenir pour marquer comme fait',
  visitLate: 'L’heure est passée : pas encore marqué comme fait',
  missedOn: (day: string) => `Prévu ${day} · pas encore fait`,
  missedNote: 'Déjà fait ? Validez-le. Plus envie ? Retirez-le. Sinon, déplacez-le à un autre moment.',
  missedRemove: 'Retirer du voyage',
  editInTrip: 'Modifier dans le voyage',
  leave: 'Départ',
  leaveBefore: (time: string, day: string) => `avant ${time}, le ${day}`,
  leaveOn: (day: string) => `le ${day}`,
  stay: 'Le logement',
  address: 'Adresse',
  instructions: 'Instructions de l’hôte',
  instructionsLater: 'Les instructions de l’hôte (le code, les clés) s’affichent ici la veille de votre arrivée.',
  instructionsNone: 'L’hôte n’a pas encore écrit d’instructions d’arrivée.',
  tips: 'Les conseils de l’hôte',
  routeHint: 'jusqu’au point de l’annonce, à 100 m près',
  write: 'Écrire à l’hôte',
  rules: 'Règles de la maison',
  rule: {
    pets: 'Animaux acceptés',
    noPets: 'Pas d’animaux',
    smoking: 'Fumeurs acceptés',
    noSmoking: 'Non-fumeur',
    events: 'Événements acceptés',
    noEvents: 'Pas d’événements',
    times: (from: string, to: string) => `Arrivée dès ${from}, départ avant ${to}`,
  },
  problem: 'Un problème sur place ?',
  confirm: 'Confirmer mon arrivée',
  seeBooking: 'Voir la réservation',
  elsewhereTitle: (place: string) => `Votre logement à ${place}`,
  elsewhereNote: 'Réservé ailleurs : ce que vous en avez noté dans le voyage.',
  reference: 'Référence',
  weatherAt: (place: string) => `La météo du jour à ${place}`,
  weatherRange: (min: number, max: number) => `${min}° / ${max}°`,
  weatherRain: (p: number) => `pluie ${p} %`,
  sunsetAt: (t: string) => `coucher ${t}`,
  sunriseAt: (t: string) => `lever ${t}`,
  clearNight: 'Nuit étoilée',
  /** A sentence for the day where the trip is, from its sky, whether it is night and how warm it is. */
  skyLine: ({ mood, night, feel, place }: { mood: string; night: boolean; feel: string; place: string }): string => {
    if (mood === 'sun')
      return night
        ? `Nuit claire sur ${place} : levez les yeux, les étoiles sont de sortie.`
        : feel === 'hot'
          ? `Le soleil cogne sur ${place} : l’ombre des ruelles et un glacier vous attendent.`
          : feel === 'warm'
            ? `Grand soleil sur ${place}, la journée s’ouvre en grand.`
            : feel === 'mild'
              ? `Un ciel limpide sur ${place}, parfait pour flâner.`
              : `Ciel clair et air vif sur ${place} : une écharpe, et la lumière est à vous.`;
    if (mood === 'partly')
      return night
        ? `Des nuages filent devant la lune, au-dessus de ${place}.`
        : `Quelques nuages sur ${place}, le soleil joue à cache-cache.`;
    if (mood === 'fog') return `${place} s’efface dans la brume : une ville à découvrir pas à pas.`;
    if (mood === 'rain')
      return night
        ? `La pluie tambourine sur ${place}, une soirée pour se mettre au chaud.`
        : `La pluie chante sur ${place} : un parapluie, et la ville est à vous.`;
    if (mood === 'snow') return `La neige feutre ${place}, chaque pas craque doucement.`;
    if (mood === 'storm') return `L’orage gronde sur ${place} : mieux vaut rester à l’abri un moment.`;
    return night
      ? `La nuit tombe, douce et voilée, sur ${place}.`
      : feel === 'freezing' || feel === 'cold'
        ? `Un ciel gris perle sur ${place}, le temps des musées et des chocolats chauds.`
        : `Un ciel gris perle sur ${place}, le temps des musées et des terrasses abritées.`;
  },
  ribbonNow: 'maintenant',
  ribbonVisits: (n: number) => (n > 1 ? `${n} visites au programme` : '1 visite au programme'),
  programTitle: 'Le fil de la journée',
  programNone: 'Une page blanche aujourd’hui : laissez-vous porter.',
  programFind: 'Trouver quoi faire',
  programAnyTime: 'Journée',
  programAll: 'Tout le programme',
  outingsTitle: (place: string) => `Flâner à ${place}`,
  outingsLine: 'Des idées à ajouter au voyage',
  planOutingsTitle: (place: string) => `Trouver quoi faire à ${place}`,
  planOutingsLine: 'Pour le voyage qui vient',
  inMyCalendar: 'Dans votre agenda',
  entryPage: 'Voir sa page',
  editInCalendar: 'Modifier dans mon agenda',
  todayEntries: 'Au programme aujourd’hui',
  allDayShort: 'Journée',
  noteMore: 'Lire la suite',
  noteLess: 'Réduire',
  startHere: 'C’est parti !',
  reviewTitle: 'Noter le voyage',
  reviewLine: 'Votre avis, et le partager',
  outingsLoading: (place: string) => `Les sorties et les lieux autour de ${place} se chargent…`,
  outingsEmpty: (place: string) => `Aucune proposition autour de ${place} pour l’instant.`,
  addYourself: 'Ajouter vous-même',
  seeAll: 'Tout voir',
  addToTrip: '+ Ajouter',
  addOf: (title: string, day: string) => `Ajouter ${title} au voyage, le ${day}`,
  addOn: (day: string) => `+ ${day}`,
  kept: (day: string) => `Dans le voyage · ${day}`,
  added: 'Ajouté au voyage : vos compagnons le voient aussi.',
  km: (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`),
  hours: (opens: string | null, closes: string | null) =>
    opens && closes ? `${opens} – ${closes}` : opens ? `dès ${opens}` : closes ? `jusqu’à ${closes}` : null,
  kinds: {
    meal: 'Repas',
    walk: 'Balade',
    culture: 'Culture',
    nature: 'Nature',
    activity: 'Activité',
    shopping: 'Marché et boutiques',
    transport: 'Trajet',
    other: 'Autre',
  } as Record<string, string>,
  finder: {
    title: 'Ajouter au voyage',
    titleTo: (trip: string) => `Ajouter à ${trip}`,
    lede: 'Cherchez sur Akoste, ou collez un lien trouvé ailleurs',
    field: 'Que voulez-vous ajouter ?',
    placeholder: 'Un logement, une sortie, un lieu, un restaurant… ou un lien',
    for: 'Pour',
    search: 'Chercher',
    scopesLabel: 'Que chercher',
    scopes: {
      all: 'Tout',
      events: 'Sorties',
      sights: 'Lieux à voir',
      meals: 'Restaurants',
      stays: 'Logements',
      link: 'Coller un lien',
    } as Record<string, string>,
    tiles: {
      events: 'Sorties',
      sights: 'Visites',
      meals: 'Restos',
      stays: 'Dormir',
      walk: 'Balade',
      link: 'Ajouter un lien',
    } as Record<string, string>,
    loading: (place: string) => `Recherche autour de ${place}…`,
    none: (place: string) => `Rien trouvé autour de ${place}.`,
    noMatch: (query: string) => `Rien ne correspond à « ${query} » ici.`,
    writeIt: (query: string) => `Ajouter « ${query} » vous-même`,
    stays: (place: string, from: string, to: string) => `Les logements libres à ${place}, du ${from} au ${to}.`,
    staysGo: 'Voir les logements',
    linkTitle: 'Un lien trouvé ailleurs ?',
    linkHint:
      'Collez-le : il est gardé dans le voyage avec le nom, le jour et l’heure que vous lui donnez. Akoste n’ouvre jamais cette page.',
    writeTitle: 'Ajouter vous-même',
    writeHint: 'Un nom suffit ; le lien et l’heure sont facultatifs.',
    url: 'Lien',
    name: 'Nom',
    day: 'Jour',
    time: 'Heure',
    optional: 'facultatif',
    send: 'Ajouter au voyage',
    back: '← Revenir à la recherche',
    close: 'Fermer',
    open: 'Chercher et ajouter au voyage',
  },
  todoBefore: 'Avant de partir',
  todoDuring: 'À faire',
  todoEmpty: 'Rien à faire pour l’instant.',
  todo: {
    pay: (place: string, amount: string) => `Payer ${place} · ${amount}`,
    payAction: (place: string) => `Confirmer le paiement de ${place}`,
    arrival: (place: string) => `Préparer votre arrivée à ${place}`,
    stay: (place: string) => `Confirmer votre arrivée à ${place}`,
    sleep: (place: string) => `Trouver où dormir à ${place}`,
    nights: (count: number) => `${n(count, 'nuit', 'nuits')} sans étape`,
    book: (title: string) => `Réserver ${title}`,
    messages: (place: string) => `Répondre à ${place}`,
    review: (place: string) => `Donner votre avis sur ${place}`,
    waiting: (place: string) => `Votre demande à ${place}`,
  } as Record<TodoKind, (...args: any[]) => string> & { payAction: (place: string) => string },
  todoDetail: {
    due: (when: string) => `Avant le ${when}`,
    on: (day: string) => `Le ${day}`,
    from: (day: string) => `À partir du ${day}`,
    stay: 'Une fois sur place ; un souci, signalez-le.',
    unread: (count: number) => n(count, 'message non lu', 'messages non lus'),
    waiting: (when: string | null) => (when ? `L’hôte répond avant le ${when}` : 'L’hôte n’a pas encore répondu'),
  },
  todoAction: {
    pay: 'Payer',
    arrival: 'Voir',
    stay: 'Voir',
    sleep: 'Chercher',
    nights: 'Voir',
    book: 'Voir',
    messages: 'Répondre',
    review: 'Donner mon avis',
    waiting: 'Voir',
  } as Record<TodoKind, string>,
  messagesTitle: 'Messages',
  messagesEmpty: 'Aucun message non lu.',
  writeToHost: 'Écrire à l’hôte',
  unread: (count: number) => n(count, 'message non lu', 'messages non lus'),
  allMessages: 'Tous les messages',
  aPlace: 'Votre logement',
  budgetTitle: 'Budget du voyage',
  budgetTotal: 'Total des séjours',
  paid: 'Payé',
  remaining: 'Reste',
  budgetBar: (paid: string, total: string) => `${paid} payés sur ${total}`,
  budgetNote: 'Le prix total de chaque séjour réservé sur Akoste. Akoste ne prend aucune commission.',
  budgetUncounted: (count: number) =>
    count > 1
      ? `${count} étapes réservées ailleurs ou par un compagnon : leur prix n’est pas compté.`
      : '1 étape réservée ailleurs ou par un compagnon : son prix n’est pas compté.',
  budgetEmpty: 'Aucun séjour de ce voyage n’est encore réservé sur Akoste.',
  passportTitle: 'Votre passeport',
  stamps: (count: number) => (count ? n(count, 'tampon', 'tampons') : 'Aucun tampon pour l’instant'),
  passportHint: 'Chaque séjour terminé sur Akoste y ajoute un tampon.',
  seePassport: 'Voir mon passeport',
};

type TodayWords = typeof FR;

const EN: TodayWords = {
  loading: 'Your trip is loading…',
  failed: 'Your trip could not be read. Try again in a moment.',
  tabsLabel: 'Parts of the dashboard',
  tabs: {
    today: 'Today',
    trip: 'Trip',
    todayWith: (count: number) => (count ? `Today · ${count} to do` : 'Today'),
    memories: 'Memories',
    messages: (count: number) => (count ? `Messages · ${count}` : 'Messages'),
  },
  wanderHere: {
    title: 'Wander where you are',
    text: 'What there is to do around you today, from events to places to see.',
    go: 'Wander around me',
    walk: 'Or walk with music, guided place after place →',
    denied: 'Your position is not available: look for a place by its name.',
    outingsTitle: 'Outings around you',
    sightsTitle: 'To visit around you',
    menuTitle: 'Wander around you',
    linkHint: 'Paste its address and give it a name: it goes to your calendar, today.',
    linkSend: 'Add to my calendar',
    loading: 'Looking for what there is to do around you…',
    emptyEvents: 'Nothing on around you today.',
    empty: 'Nothing to propose around you today.',
    end: 'That’s all around you.',
    again: 'See what I passed again',
    wider: 'Look farther',
    keepOf: 'Keep “{title}” in my calendar',
    kept: 'In your calendar: {title}, on {day}.',
  },
  noTrip: {
    title: 'No trip under way or to come',
    text: 'Prepare the next one: its stages, where to sleep, what to do there, with your group.',
    search: 'Find a place to stay',
    past: 'My past trips',
    form: { title: 'New trip', name: 'Trip name', from: 'From', to: 'To', submit: 'Create the trip' },
  },
  countdown: (c: Countdown): string =>
    c.kind === 'today'
      ? 'Off we go!'
      : c.kind === 'tomorrow'
        ? 'Tomorrow we’re off!'
        : c.kind === 'in'
          ? `${c.days} days to go`
          : c.kind === 'day'
            ? `Day ${c.day} of ${c.of}`
            : 'Trip over',
  nights: (count: number) => n(count, 'night', 'nights'),
  stages: (count: number) => n(count, 'stage', 'stages'),
  travellers: (count: number) => n(count, 'traveller', 'travellers'),
  groupOf: (names: string) => `The group: ${names}`,
  someone: 'Someone',
  invite: 'Invite',
  inviteCopied: 'Invitation link copied: send it to whoever comes with you.',
  inviteFailed: 'The link could not be copied: open the trip to share it.',
  inviteText: (trip: string) => `Join the trip “${trip}” on Akoste`,
  stageLabel: 'The stages',
  state: {
    paid: 'Paid',
    toPay: (due: string | null) => (due ? `To pay before ${due}` : 'To pay'),
    action: 'Payment to confirm',
    paying: 'Payment under way',
    requested: 'Waiting for the host',
    booked: 'Booked',
    bookedByCompanion: 'Booked by a companion',
    elsewhere: 'Booked elsewhere, followed here',
    cancelled: 'Booking cancelled',
    none: 'Nowhere to sleep yet',
  },
  findStay: 'Find a place to stay',
  leg: (from: string, to: string, day: string) => `Next journey, ${day}: ${from} → ${to}`,
  firstLeg: (to: string, day: string) => `Next journey, ${day}: to ${to}`,
  firstLegFacts: 'The way from wherever you are.',
  firstLegFrom: (from: string, to: string, day: string) => `Next journey, ${day}: from ${from} to ${to}`,
  firstLegFromFacts: 'From your starting city.',
  setOffAt: (time: string) => `leaving at ${time}`,
  journeyThere: (to: string) => `On the way to ${to}`,
  journeyBack: (to: string | null) => (to ? `Back to ${to}` : 'The way back'),
  journeyFrom: (from: string) => `From ${from}`,
  journeyMove: (from: string, to: string) => `${from} → ${to}`,
  modes: {
    car: 'Car',
    train: 'Train',
    plane: 'Plane',
    bus: 'Bus',
    boat: 'Boat',
    bike: 'Bike',
    walk: 'On foot',
  } as Record<string, string>,
  legFacts: (km: number | null, minutes: number | null, mode: string, estimated: boolean) =>
    [
      km !== null ? `${Math.round(km)} km` : null,
      minutes !== null ? `about ${duration(minutes, 'en')} ${MODES.en[mode] ?? ''}`.trim() : null,
      estimated ? 'estimated as the crow flies' : null,
    ]
      .filter(Boolean)
      .join(' · '),
  route: 'Directions',
  walkFrom: (minutes: number) => `≈ ${minutes} min walk`,
  routeWalking: 'Walking directions',
  reminder: (minutes: number | null) =>
    minutes ? `Reminder ${minutes === 60 ? '1 h' : `${minutes} min`} before` : 'Reminder',
  reminderChoices: [
    ['', 'No reminder'],
    ['15', '15 min before'],
    ['30', '30 min before'],
    ['60', '1 h before'],
  ] as [string, string][],
  reminderSaved: 'Reminder saved: it rings in the trip’s calendar added to your phone.',
  reminderRemoved: 'Reminder removed.',
  routeTo: (place: string) => `Directions to ${place}`,
  calendar: 'Add to my calendar',
  subscribe: 'Subscribe (Apple, Outlook…)',
  google: 'Google Calendar',
  calendarHint: 'The trip is added to your calendar and kept up to date there.',
  openTrip: 'Plan the trip',
  editTrip: 'Edit the trip',
  tripSettings: 'Manage the trip',
  changeStart: 'Change when the trip starts',
  changeEnd: 'Change when the trip ends',
  datesChanged: 'Trip dates changed.',
  nextTrip: {
    title: 'Your next escape',
    none: 'What next?',
    start: 'Plan a new trip',
  },
  due: 'First things first',
  payTitle: (place: string) => `Pay for ${place}`,
  payDetail: (amount: string, due: string | null) =>
    due
      ? `${amount} before ${due}: unpaid, the booking lapses and the nights are released.`
      : `${amount}: unpaid, the booking lapses and the nights are released.`,
  payAction: (place: string) => `Your bank asks you to confirm the payment for ${place}.`,
  pay: (amount: string) => `Pay ${amount}`,
  continuePay: 'Continue the payment',
  sleepTitle: (place: string) => `Find where to sleep in ${place}`,
  sleepDetail: (day: string) => `From ${day}, no place is booked for this stage.`,
  search: 'Search',
  arrivalTitle: (place: string) => `Your arrival in ${place}`,
  prepareArrival: (place: string) => `Prepare your arrival in ${place}`,
  tomorrow: 'Tomorrow',
  visitsPlanned: (count: number) => n(count, 'visit planned', 'visits planned'),
  seeStage: 'See in the trip',
  seeNextDay: 'See the next day',
  seeNextStage: 'See the next stage',
  seeNextTrip: 'See the next trip',
  freeDay: 'A free day',
  stayTitle: (place: string) => `Your stay in ${place}`,
  arrive: 'Arrival',
  arriveFrom: (time: string) => `from ${time}`,
  leaveStay: 'Leaving your place',
  arriveStay: 'Arriving at your place',
  visitDone: 'Done',
  visitUndone: 'Not done yet',
  holdToMark: 'Hold to mark as done',
  visitLate: 'Its time has passed: not marked done yet',
  missedOn: (day: string) => `Planned ${day} · not done yet`,
  missedNote: 'Done already? Mark it done. Not keen any more? Remove it. Otherwise, move it to another moment.',
  missedRemove: 'Remove from the trip',
  editInTrip: 'Change in the trip',
  leave: 'Departure',
  leaveBefore: (time: string, day: string) => `before ${time}, on ${day}`,
  leaveOn: (day: string) => `on ${day}`,
  stay: 'The place',
  address: 'Address',
  instructions: 'The host’s instructions',
  instructionsLater: 'The host’s instructions (the code, the keys) show here the day before you arrive.',
  instructionsNone: 'The host has not written arrival instructions yet.',
  tips: 'The host’s tips',
  routeHint: 'to the listing’s point, within 100 m',
  write: 'Write to the host',
  rules: 'House rules',
  rule: {
    pets: 'Pets welcome',
    noPets: 'No pets',
    smoking: 'Smoking allowed',
    noSmoking: 'No smoking',
    events: 'Events allowed',
    noEvents: 'No events',
    times: (from: string, to: string) => `Check-in from ${from}, check-out before ${to}`,
  },
  problem: 'A problem on site?',
  confirm: 'Confirm my arrival',
  seeBooking: 'See the booking',
  elsewhereTitle: (place: string) => `Your place in ${place}`,
  elsewhereNote: 'Booked elsewhere: what you noted of it in the trip.',
  reference: 'Reference',
  weatherAt: (place: string) => `Today’s weather in ${place}`,
  weatherRange: (min: number, max: number) => `${min}° / ${max}°`,
  weatherRain: (p: number) => `${p}% rain`,
  sunsetAt: (t: string) => `sunset ${t}`,
  sunriseAt: (t: string) => `sunrise ${t}`,
  clearNight: 'Starry night',
  skyLine: ({ mood, night, feel, place }: { mood: string; night: boolean; feel: string; place: string }): string => {
    if (mood === 'sun')
      return night
        ? `A clear night over ${place}: look up, the stars are out.`
        : feel === 'hot'
          ? `The sun beats down on ${place}: shady lanes and an ice cream await.`
          : feel === 'warm'
            ? `Bright sunshine over ${place}, the day opens wide.`
            : feel === 'mild'
              ? `A crystal-clear sky over ${place}, made for wandering.`
              : `Clear skies and crisp air over ${place}: a scarf, and the light is yours.`;
    if (mood === 'partly')
      return night
        ? `Clouds drift across the moon above ${place}.`
        : `A few clouds over ${place}, the sun playing hide and seek.`;
    if (mood === 'fog') return `${place} fades into the mist: a town to find step by step.`;
    if (mood === 'rain')
      return night
        ? `Rain drums on ${place}, an evening to stay somewhere warm.`
        : `Rain sings over ${place}: an umbrella, and the town is yours.`;
    if (mood === 'snow') return `Snow hushes ${place}, every step softly crunching.`;
    if (mood === 'storm') return `Thunder rolls over ${place}: best to shelter for a while.`;
    return night
      ? `Night falls, soft and veiled, over ${place}.`
      : feel === 'freezing' || feel === 'cold'
        ? `A pearl-grey sky over ${place}, time for museums and hot chocolate.`
        : `A pearl-grey sky over ${place}, time for museums and sheltered terraces.`;
  },
  ribbonNow: 'now',
  ribbonVisits: (n: number) => (n > 1 ? `${n} visits planned` : '1 visit planned'),
  programTitle: 'The thread of the day',
  programNone: 'A blank page today: let the day carry you.',
  programFind: 'Find something to do',
  programAnyTime: 'All day',
  programAll: 'The whole plan',
  outingsTitle: (place: string) => `Wander in ${place}`,
  outingsLine: 'Ideas to add to the trip',
  planOutingsTitle: (place: string) => `Find things to do in ${place}`,
  planOutingsLine: 'For the trip to come',
  inMyCalendar: 'In your calendar',
  entryPage: 'See its page',
  editInCalendar: 'Change in my calendar',
  todayEntries: 'On today',
  allDayShort: 'All day',
  noteMore: 'Read more',
  noteLess: 'Show less',
  startHere: 'Let’s go!',
  reviewTitle: 'Rate the trip',
  reviewLine: 'Your review, and share it',
  outingsLoading: (place: string) => `The outings and places around ${place} are loading…`,
  outingsEmpty: (place: string) => `Nothing proposed around ${place} for now.`,
  addYourself: 'Add your own',
  seeAll: 'See all',
  addToTrip: '+ Add',
  addOf: (title: string, day: string) => `Add ${title} to the trip, on ${day}`,
  addOn: (day: string) => `+ ${day}`,
  kept: (day: string) => `In the trip · ${day}`,
  added: 'Added to the trip: your companions see it too.',
  km: (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`),
  hours: (opens: string | null, closes: string | null) =>
    opens && closes ? `${opens} – ${closes}` : opens ? `from ${opens}` : closes ? `until ${closes}` : null,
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
  finder: {
    title: 'Add to the trip',
    titleTo: (trip: string) => `Add to ${trip}`,
    lede: 'Search Akoste, or paste a link found elsewhere',
    field: 'What do you want to add?',
    placeholder: 'A place to stay, an outing, a sight, a restaurant… or a link',
    for: 'For',
    search: 'Search',
    scopesLabel: 'What to search',
    scopes: {
      all: 'All',
      events: 'Outings',
      sights: 'Sights',
      meals: 'Restaurants',
      stays: 'Places to stay',
      link: 'Paste a link',
    },
    tiles: { events: 'Outings', sights: 'Sights', meals: 'Food', stays: 'Stay', walk: 'Walk', link: 'Add a link' },
    loading: (place: string) => `Searching around ${place}…`,
    none: (place: string) => `Nothing found around ${place}.`,
    noMatch: (query: string) => `Nothing matches “${query}” here.`,
    writeIt: (query: string) => `Add “${query}” yourself`,
    stays: (place: string, from: string, to: string) => `The places free in ${place}, from ${from} to ${to}.`,
    staysGo: 'See the places',
    linkTitle: 'A link found elsewhere?',
    linkHint:
      'Paste it: it is kept in the trip with the name, the day and the time you give it. Akoste never opens that page.',
    writeTitle: 'Add your own',
    writeHint: 'A name is enough; the link and the time are optional.',
    url: 'Link',
    name: 'Name',
    day: 'Day',
    time: 'Time',
    optional: 'optional',
    send: 'Add to the trip',
    back: '← Back to the search',
    close: 'Close',
    open: 'Search and add to the trip',
  },
  todoBefore: 'Before you leave',
  todoDuring: 'To do',
  todoEmpty: 'Nothing to do for now.',
  todo: {
    pay: (place: string, amount: string) => `Pay for ${place} · ${amount}`,
    payAction: (place: string) => `Confirm the payment for ${place}`,
    arrival: (place: string) => `Prepare your arrival at ${place}`,
    stay: (place: string) => `Confirm your arrival at ${place}`,
    sleep: (place: string) => `Find where to sleep in ${place}`,
    nights: (count: number) => `${n(count, 'night', 'nights')} without a stage`,
    book: (title: string) => `Book ${title}`,
    messages: (place: string) => `Answer ${place}`,
    review: (place: string) => `Review your stay at ${place}`,
    waiting: (place: string) => `Your request to ${place}`,
  },
  todoDetail: {
    due: (when: string) => `Before ${when}`,
    on: (day: string) => `On ${day}`,
    from: (day: string) => `From ${day}`,
    stay: 'Once you are there; if something is wrong, say so.',
    unread: (count: number) => n(count, 'unread message', 'unread messages'),
    waiting: (when: string | null) => (when ? `The host answers before ${when}` : 'The host has not answered yet'),
  },
  todoAction: {
    pay: 'Pay',
    arrival: 'See',
    stay: 'See',
    sleep: 'Search',
    nights: 'See',
    book: 'See',
    messages: 'Answer',
    review: 'Review',
    waiting: 'See',
  },
  messagesTitle: 'Messages',
  messagesEmpty: 'No unread message.',
  writeToHost: 'Write to the host',
  unread: (count: number) => n(count, 'unread message', 'unread messages'),
  allMessages: 'All messages',
  aPlace: 'Your place',
  budgetTitle: 'Trip budget',
  budgetTotal: 'Total of the stays',
  paid: 'Paid',
  remaining: 'Left',
  budgetBar: (paid: string, total: string) => `${paid} paid of ${total}`,
  budgetNote: 'The total price of each stay booked on Akoste. Akoste takes no commission.',
  budgetUncounted: (count: number) =>
    count > 1
      ? `${count} stages booked elsewhere or by a companion: their price is not counted.`
      : '1 stage booked elsewhere or by a companion: its price is not counted.',
  budgetEmpty: 'No stay of this trip is booked on Akoste yet.',
  passportTitle: 'Your passport',
  stamps: (count: number) => (count ? n(count, 'stamp', 'stamps') : 'No stamp yet'),
  passportHint: 'Every stay completed on Akoste adds a stamp to it.',
  seePassport: 'See my passport',
};

const MODES: Record<'fr' | 'en', Record<string, string>> = {
  fr: { driving: 'en voiture', cycling: 'à vélo', walking: 'à pied', transit: 'en transports' },
  en: { driving: 'by car', cycling: 'by bike', walking: 'on foot', transit: 'by public transport' },
};

/** A journey's length in hours and minutes, as each language writes it (1 h 10, 1 h 10 min). */
function duration(minutes: number, language: 'fr' | 'en'): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (language === 'fr') return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

export type { TodayWords };

/** The dashboard's words, in the page's language. */
export const todayWords = (): TodayWords => (lang() === 'en' ? EN : FR);
