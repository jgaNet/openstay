import { AmenityName } from '@SharedKernel/Domain/Amenities';

import { SETTING_LABELS } from '@Contexts/Listings/Application/SettingLabels';

/** The languages the journey's questions are written in; any other reader is answered in English. */
export type ChecklistLanguage = 'fr' | 'en';

/** The words of the journey in one language: each step's question, the amenities' labels, the blockers' messages, the reasons. */
export interface ChecklistTexts {
  start: string;
  questions: Record<
    | 'location'
    | 'layout'
    | 'amenities'
    | 'settings'
    | 'pricing'
    | 'rules'
    | 'texts'
    | 'photos'
    | 'registration'
    | 'arrival'
    | 'visibility'
    | 'review',
    string
  >;
  fields: Record<
    'address' | 'capacity' | 'bedrooms' | 'beds' | 'bathrooms' | 'nightlyPrice' | 'cleaningFee' | 'cancellationPolicy',
    string
  >;
  policies: Record<'flexible' | 'moderate' | 'strict', string>;
  amenities: Record<AmenityName, string>;
  /** How each setting reads (ADR 122). */
  /** Each setting of the list, by name, in the order of the list (ADR 122, ADR 124). */
  settingLabels: Record<string, string>;
  blockers: Record<string, string>;
  reasons: {
    policy: string;
    cityTax: string;
    visibility: string;
    /** Why a listing that follows outside calendars is advised to take bookings on request (the calendar-sync-health storm). */
    outsideCalendars: string;
  };
  /** How each visibility reads, by value (the unlisted-listing storm). */
  visibilities: Record<'listed' | 'unlisted', string>;
  /** The lines of the preview shown to the host before the approval to publish; `{name}` is filled in. */
  preview: PreviewTexts;
}

export interface PreviewTexts {
  locale: string;
  counts: Record<'guests' | 'bedrooms' | 'beds' | 'bathrooms', [one: string, many: string]>;
  price: string;
  free: string;
  taxCityAmount: string;
  taxCityPercent: string;
  taxHost: string;
  taxNone: string;
  terms: string;
  modes: Record<string, string>;
  rules: string;
  yes: string;
  no: string;
  amenities: string;
  noAmenities: string;
  settings: string;
  photos: string;
  noPhotos: string;
  registration: string;
  /** Whether the search will show it; `{visibility}` is its label. */
  visibility: string;
  noDescription: string;
  link: string;
}

const FR: ChecklistTexts = {
  start:
    'Où se trouve le logement (adresse complète), combien de voyageurs peut-il accueillir, à quel prix par nuit et avec quels frais de ménage ? ' +
    'S’il est déjà loué ailleurs (Airbnb, Booking.com…), vous pouvez coller sa description ou donner le lien de son annonce : je vous proposerai chaque réponse à confirmer.',
  questions: {
    location: 'Où se trouve le logement ? (adresse complète)',
    layout: 'Combien de voyageurs, de chambres, de lits et de salles de bain ?',
    amenities: 'Quels équipements le logement propose-t-il ?',
    settings:
      'Comment décrire le lieu ? Son cadre (mer, montagne, campagne, ville…), sa vue, ce qui est à proximité, le type de lieu. Facultatif, mais les voyageurs cherchent par ces mots.',
    pricing: 'Quel prix par nuit et quels frais de ménage ?',
    rules: 'Annulation, animaux, horaires, mode de réservation, durée minimale : on garde les valeurs par défaut ?',
    texts: 'Ce titre et cette description vous conviennent-ils ?',
    photos:
      'Ajoutez les photos de votre logement : envoyez-les ici, plusieurs à la fois si vous voulez, ou depuis votre appareil par le lien.',
    registration: "Quel est votre numéro d'enregistrement ?",
    arrival:
      'Que doit savoir le voyageur pour entrer (clés, boîte à code, digicode, qui appeler) ? Il le recevra la veille de son arrivée, et pas avant.',
    visibility:
      "L'annonce doit-elle apparaître dans la recherche ? Non listée, elle reste réservable par qui a son lien, mais n'est proposée à personne.",
    review: 'Voici le récapitulatif : on publie ?',
  },
  fields: {
    address: 'Adresse complète',
    capacity: 'Voyageurs',
    bedrooms: 'Chambres',
    beds: 'Lits',
    bathrooms: 'Salles de bain',
    nightlyPrice: 'Prix par nuit',
    cleaningFee: 'Frais de ménage',
    cancellationPolicy: "Conditions d'annulation",
  },
  policies: { flexible: 'Flexible', moderate: 'Modérée', strict: 'Stricte' },
  amenities: {
    wifi: 'Wifi',
    kitchen: 'Cuisine équipée',
    parking: 'Parking',
    washer: 'Lave-linge',
    'air-conditioning': 'Climatisation',
    heating: 'Chauffage',
    pool: 'Piscine',
    garden: 'Jardin',
    workspace: 'Espace de travail',
  },
  settingLabels: SETTING_LABELS.fr.settings,
  blockers: {
    TermsNotAccepted: 'Les conditions de Port Ouvert en vigueur ne sont pas acceptées : à faire dans votre compte.',
    RegistrationNumberRequired: "La commune exige un numéro d'enregistrement.",
    RegistrationNumberDoesNotMatch: "Le numéro d'enregistrement n'a pas le format de la commune.",
    ListingIsSuspendedByModeration: "L'annonce est suspendue par la modération.",
  },
  reasons: {
    policy: 'La plus courante ; elle se change à tout moment avant la publication.',
    cityTax: 'La commune fixe la taxe de séjour ; Port Ouvert l’applique à chaque nuit.',
    visibility: 'Les voyageurs la trouvent ; elle se change à tout moment, sans approbation.',
    outsideCalendars:
      'Ce logement suit des calendriers extérieurs, que les autres sites ne relisent que toutes les quelques heures : une nuit réservée ici peut l’être aussi là-bas entre-temps. Sur demande, vous acceptez chaque séjour après avoir vérifié vos autres calendriers. C’est un conseil : vous pouvez garder la réservation instantanée.',
  },
  visibilities: { listed: 'listée dans la recherche', unlisted: 'non listée : absente de la recherche' },
  preview: {
    locale: 'fr-FR',
    counts: {
      guests: ['voyageur', 'voyageurs'],
      bedrooms: ['chambre', 'chambres'],
      beds: ['lit', 'lits'],
      bathrooms: ['salle de bain', 'salles de bain'],
    },
    price: 'Prix : {nightly} par nuit, ménage {cleaning}',
    free: 'Gratuit : hébergement sans contrepartie, {max} nuits au plus, sur demande avec un message de présentation',
    taxCityAmount: 'Taxe de séjour : {amount} par voyageur et par nuit, fixée par la commune',
    taxCityPercent: 'Taxe de séjour : {percent} % du prix de la nuit par voyageur, {cap} au plus, fixée par la commune',
    taxHost: 'Taxe de séjour : {amount} par voyageur et par nuit',
    taxNone: 'Taxe de séjour : aucune',
    terms: 'Annulation : {policy} · Réservation : {mode} · Séjour : {min} à {max} nuits',
    modes: { instant: 'immédiate', request: 'sur demande' },
    rules: 'Arrivée dès {in}, départ avant {out} · Animaux : {pets} · Fumeurs : {smoking} · Fêtes : {events}',
    yes: 'oui',
    no: 'non',
    amenities: 'Équipements : {list}',
    noAmenities: 'Équipements : aucun déclaré',
    settings: 'Cadre : {list}',
    photos: 'Photos : {n} (couverture : {cover})',
    noPhotos: 'Photos : aucune',
    registration: "Numéro d'enregistrement : {number}",
    visibility: 'Recherche : {visibility}',
    noDescription: '(pas encore de description)',
    link: 'La fiche telle que les voyageurs la verront : {url}',
  },
};

const EN: ChecklistTexts = {
  start:
    'Where is the home (full address), how many guests does it sleep, what is the nightly price and the cleaning fee? ' +
    'If it is already let elsewhere (Airbnb, Booking.com…), you may paste its description or give the link to its listing: I will propose each answer for you to confirm.',
  questions: {
    location: 'Where is the home? (full address)',
    layout: 'How many guests, bedrooms, beds and bathrooms?',
    amenities: 'What amenities does the home offer?',
    settings:
      'How would you describe the place? Its setting (sea, mountains, countryside, city…), its view, what is nearby, the kind of place. Optional, but travellers search by these words.',
    pricing: 'What nightly price and what cleaning fee?',
    rules: 'Cancellation, pets, times, booking mode, minimum stay: keep the defaults?',
    texts: 'Are this title and this description right?',
    photos:
      'Add the photos of your home: send them here, several at once if you like, or from your device through the link.',
    registration: 'What is your registration number?',
    arrival:
      'What does the traveller need to get in (keys, key box, door code, whom to call)? They get it the day before they arrive, and not before.',
    visibility:
      'Should the listing show in search? Unlisted, it can still be booked by anyone with its link, but it is offered to no one.',
    review: 'Here is the summary: shall we publish?',
  },
  fields: {
    address: 'Full address',
    capacity: 'Guests',
    bedrooms: 'Bedrooms',
    beds: 'Beds',
    bathrooms: 'Bathrooms',
    nightlyPrice: 'Nightly price',
    cleaningFee: 'Cleaning fee',
    cancellationPolicy: 'Cancellation policy',
  },
  policies: { flexible: 'Flexible', moderate: 'Moderate', strict: 'Strict' },
  amenities: {
    wifi: 'Wi-Fi',
    kitchen: 'Kitchen',
    parking: 'Parking',
    washer: 'Washer',
    'air-conditioning': 'Air conditioning',
    heating: 'Heating',
    pool: 'Pool',
    garden: 'Garden',
    workspace: 'Workspace',
  },
  settingLabels: SETTING_LABELS.en.settings,
  blockers: {
    TermsNotAccepted: "Port Ouvert's terms in force are not accepted: accept them in your account.",
    RegistrationNumberRequired: 'The town requires a registration number.',
    RegistrationNumberDoesNotMatch: "The registration number does not have the town's format.",
    ListingIsSuspendedByModeration: 'The listing is suspended by moderation.',
  },
  reasons: {
    policy: 'The most common one; it can be changed at any time before publishing.',
    cityTax: 'The town sets the tourist tax; Port Ouvert applies it to every night.',
    visibility: 'Travellers find it; it can be changed at any time, with no approval.',
    outsideCalendars:
      'This place follows outside calendars, which the other sites read again only every few hours: a night booked here may be booked there in between. On request, you accept each stay after checking your other calendars. This is advice: you may keep instant booking.',
  },
  visibilities: { listed: 'listed in search', unlisted: 'unlisted: left out of search' },
  preview: {
    locale: 'en-GB',
    counts: {
      guests: ['guest', 'guests'],
      bedrooms: ['bedroom', 'bedrooms'],
      beds: ['bed', 'beds'],
      bathrooms: ['bathroom', 'bathrooms'],
    },
    price: 'Price: {nightly} per night, cleaning {cleaning}',
    free: 'Free: hosting for nothing in return, {max} nights at most, on request with an introduction',
    taxCityAmount: 'Tourist tax: {amount} per guest and night, set by the town',
    taxCityPercent: "Tourist tax: {percent}% of the night's price per guest, {cap} at most, set by the town",
    taxHost: 'Tourist tax: {amount} per guest and night',
    taxNone: 'Tourist tax: none',
    terms: 'Cancellation: {policy} · Booking: {mode} · Stay: {min} to {max} nights',
    modes: { instant: 'instant', request: 'on request' },
    rules: 'Check-in from {in}, check-out before {out} · Pets: {pets} · Smoking: {smoking} · Events: {events}',
    yes: 'yes',
    no: 'no',
    amenities: 'Amenities: {list}',
    noAmenities: 'Amenities: none declared',
    settings: 'Setting: {list}',
    photos: 'Photos: {n} (cover: {cover})',
    noPhotos: 'Photos: none',
    registration: 'Registration number: {number}',
    visibility: 'Search: {visibility}',
    noDescription: '(no description yet)',
    link: 'The page as travellers will see it: {url}',
  },
};

/** The words for a reader: French for a French tag (`fr`, `fr-FR`, `fr-CH`), English for any other. */
export function textsFor(tag: string | null | undefined): { language: ChecklistLanguage; texts: ChecklistTexts } {
  return (tag ?? '').toLowerCase().split('-')[0] === 'fr'
    ? { language: 'fr', texts: FR }
    : { language: 'en', texts: EN };
}
