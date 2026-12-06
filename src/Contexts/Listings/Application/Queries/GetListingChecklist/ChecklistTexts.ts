import { AmenityName } from '@SharedKernel/Domain/Amenities';

/** The languages the journey's questions are written in; any other reader is answered in English. */
export type ChecklistLanguage = 'fr' | 'en';

/** The words of the journey in one language: each step's question, the amenities' labels, the blockers' messages, the reasons. */
export interface ChecklistTexts {
  start: string;
  questions: Record<
    'location' | 'layout' | 'amenities' | 'pricing' | 'rules' | 'texts' | 'photos' | 'registration' | 'review',
    string
  >;
  fields: Record<
    'address' | 'capacity' | 'bedrooms' | 'beds' | 'bathrooms' | 'nightlyPrice' | 'cleaningFee' | 'cancellationPolicy',
    string
  >;
  policies: Record<'flexible' | 'moderate' | 'strict', string>;
  amenities: Record<AmenityName, string>;
  blockers: Record<string, string>;
  reasons: { policy: string; cityTax: string };
}

const FR: ChecklistTexts = {
  start:
    'Où se trouve le logement (adresse complète), combien de voyageurs peut-il accueillir, à quel prix par nuit et avec quels frais de ménage ?',
  questions: {
    location: 'Où se trouve le logement ? (adresse complète)',
    layout: 'Combien de voyageurs, de chambres, de lits et de salles de bain ?',
    amenities: 'Quels équipements le logement propose-t-il ?',
    pricing: 'Quel prix par nuit et quels frais de ménage ?',
    rules: 'Annulation, animaux, horaires, mode de réservation, durée minimale : on garde les valeurs par défaut ?',
    texts: 'Ce titre et cette description vous conviennent-ils ?',
    photos: 'Ajoutez vos photos depuis votre appareil par ce lien, plusieurs à la fois si vous voulez.',
    registration: "Quel est votre numéro d'enregistrement ?",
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
  blockers: {
    TermsNotAccepted: "Les conditions d'OpenStay en vigueur ne sont pas acceptées : à faire dans votre compte.",
    RegistrationNumberRequired: "La commune exige un numéro d'enregistrement.",
    RegistrationNumberDoesNotMatch: "Le numéro d'enregistrement n'a pas le format de la commune.",
    ListingIsSuspendedByModeration: "L'annonce est suspendue par la modération.",
  },
  reasons: {
    policy: 'La plus courante ; elle se change à tout moment avant la publication.',
    cityTax: 'La commune fixe la taxe de séjour ; OpenStay l’applique à chaque nuit.',
  },
};

const EN: ChecklistTexts = {
  start:
    'Where is the home (full address), how many guests does it sleep, what is the nightly price and the cleaning fee?',
  questions: {
    location: 'Where is the home? (full address)',
    layout: 'How many guests, bedrooms, beds and bathrooms?',
    amenities: 'What amenities does the home offer?',
    pricing: 'What nightly price and what cleaning fee?',
    rules: 'Cancellation, pets, times, booking mode, minimum stay: keep the defaults?',
    texts: 'Are this title and this description right?',
    photos: 'Add your photos from your device through this link, several at once if you like.',
    registration: 'What is your registration number?',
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
  blockers: {
    TermsNotAccepted: "OpenStay's terms in force are not accepted: accept them in your account.",
    RegistrationNumberRequired: 'The town requires a registration number.',
    RegistrationNumberDoesNotMatch: "The registration number does not have the town's format.",
    ListingIsSuspendedByModeration: 'The listing is suspended by moderation.',
  },
  reasons: {
    policy: 'The most common one; it can be changed at any time before publishing.',
    cityTax: 'The town sets the tourist tax; OpenStay applies it to every night.',
  },
};

/** The words for a reader: French for a French tag (`fr`, `fr-FR`, `fr-CH`), English for any other. */
export function textsFor(tag: string | null | undefined): { language: ChecklistLanguage; texts: ChecklistTexts } {
  return (tag ?? '').toLowerCase().split('-')[0] === 'fr'
    ? { language: 'fr', texts: FR }
    : { language: 'en', texts: EN };
}
