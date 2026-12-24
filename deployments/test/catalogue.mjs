/**
 * What the test listings are (ADR 212), without making any: seed.mjs makes them through the API, and tests/site/test-catalogue.test.mjs
 * holds what a search of them finds. Every listing is a function of its number, so that a second run finds the first one's by title:
 * the list is only ever appended to, never reordered.
 *
 * - About a thousand listings around the chef-lieu of every département (places.mjs), in turn.
 * - Then six listings in each of the towns travellers go to that are not a chef-lieu (TOURIST_TOWNS: Aix-en-Provence, Arles…), so
 *   that a trip through Provence or along a coast finds several places at every stage: a free one, and the others with different
 *   kinds, prices and cancellation policies.
 * - A photo that fits the place: the sea on a coast, the mountains in the mountains, a street or old stones in a town, the fields in
 *   the country — never a lake in Marseille, nor a landmark of another country.
 * - The tourist tax a host declares, by the night and the guest, on every listing that is not hosted for free.
 */
import { PLACES } from './places.mjs';

/** The listings around the chef-lieux, before the tourist towns'. */
export const CHEF_LIEU_LISTINGS = 1000;

/** The listings in each tourist town. */
export const PER_TOURIST_TOWN = 6;

/**
 * Towns travellers go to that are not a chef-lieu, with their setting. Appended to only: a town moved or removed would renumber the
 * listings after it, and a second run would make them again.
 */
export const TOURIST_TOWNS = [
  ['13', 'Aix-en-Provence', '13090', 43.529, 5.447, 'town'],
  ['13', 'Arles', '13200', 43.677, 4.63, 'town'],
  ['13', 'Saint-Rémy-de-Provence', '13210', 43.789, 4.832, 'country'],
  ['13', 'Cassis', '13260', 43.214, 5.538, 'sea'],
  ['84', 'L’Isle-sur-la-Sorgue', '84800', 43.919, 5.051, 'country'],
  ['84', 'Gordes', '84220', 43.911, 5.2, 'country'],
  ['83', 'Saint-Tropez', '83990', 43.27, 6.64, 'sea'],
  ['06', 'Antibes', '06600', 43.581, 7.125, 'sea'],
  ['35', 'Saint-Malo', '35400', 48.649, -2.026, 'sea'],
  ['14', 'Honfleur', '14600', 49.419, 0.233, 'sea'],
  ['64', 'Biarritz', '64200', 43.483, -1.559, 'sea'],
  ['74', 'Chamonix-Mont-Blanc', '74400', 45.924, 6.869, 'mountain'],
  ['24', 'Sarlat-la-Canéda', '24200', 44.889, 1.216, 'country'],
  ['37', 'Amboise', '37400', 47.413, 0.982, 'country'],
].map(([code, town, postalCode, latitude, longitude, setting]) => ({
  code,
  town,
  postalCode,
  latitude,
  longitude,
  timeZone: 'Europe/Paris',
  setting,
}));

/** The chef-lieux by the sea and in the mountains; any other is a town for a flat and the country for a house. */
const COAST = new Set(['06', '13', '17', '22', '2A', '2B', '56', '83', '971', '972', '973', '974', '976']);
const MOUNTAINS = new Set(['04', '05', '09', '15', '38', '43', '48', '65', '73', '74']);

/**
 * Photos under a free licence (Unsplash's, served by picsum.photos), by the setting they show, each looked at: nothing that is a
 * landmark of another country (no bridge of New York, no castle of Bavaria, no white village of the Cyclades).
 */
export const PHOTOS_BY_SETTING = {
  sea: [13, 14, 16, 37, 58, 87],
  mountain: [15, 28, 29, 128, 11],
  town: [57, 61, 78, 164, 188, 42],
  country: [17, 76, 85, 112, 116, 142],
};
const photoUrl = id => `https://picsum.photos/id/${id}/1600/1067.jpg`;

/** The kinds of place, each with what it sleeps, what a night costs around, in cents, and whether it is a town's. */
const KINDS = [
  { name: 'Studio', capacity: [1, 2], bedrooms: 0, price: [4500, 8000], town: true },
  { name: 'Appartement', capacity: [2, 4], bedrooms: 1, price: [6000, 12000], town: true },
  { name: 'Maison', capacity: [4, 8], bedrooms: 3, price: [9000, 22000], town: false },
  { name: 'Chambre d’hôtes', capacity: [1, 2], bedrooms: 1, price: [5000, 9000], town: false },
  { name: 'Gîte', capacity: [4, 10], bedrooms: 3, price: [8000, 20000], town: false },
  { name: 'Cabane', capacity: [2, 4], bedrooms: 1, price: [7000, 14000], town: false },
  { name: 'Roulotte', capacity: [2, 3], bedrooms: 1, price: [5500, 9500], town: false },
  { name: 'Loft', capacity: [2, 4], bedrooms: 2, price: [9000, 16000], town: true },
];
const QUALITIES = ['calme', 'au cœur de la ville', 'avec jardin', 'avec vue', 'cosy', 'tout confort', 'pour la famille', 'au vert'];
const POLICIES = ['flexible', 'moderate', 'strict'];
const AMENITIES = ['wifi', 'kitchen', 'parking', 'washer', 'air-conditioning', 'heating', 'pool', 'garden', 'workspace'];

export const ARRIVAL =
  'Annonce de test : la boîte à clés est à gauche de la porte, code 1234. Rien de cela n’existe : ce séjour sert à tester Akoste.';

/** The tourist tax a guest pays a night, in cents, by setting: what a furnished let declares around there. */
const TOURIST_TAX = { town: 110, sea: 150, mountain: 90, country: 80 };

/** A generator seeded by the listing's number (mulberry32): the same run gives the same listings, so a second run finds them by title. */
function random(seed) {
  let state = (seed * 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where a chef-lieu's listing is: by the sea, in the mountains, or a town's or the country's by its kind. */
function settingOf(place, kind) {
  if (COAST.has(place.code)) return 'sea';
  if (MOUNTAINS.has(place.code)) return kind.town ? 'town' : 'mountain';
  return kind.town ? 'town' : 'country';
}

/** The photo of the n-th listing: one of its setting's, in turn. */
const photoOf = (setting, n) => photoUrl(PHOTOS_BY_SETTING[setting][n % PHOTOS_BY_SETTING[setting].length]);

/** What every listing is made of, from its number, its place, its kind, its policy and whether it is hosted for free. */
function listingOf(n, { place, setting, kind, policy, free, next }) {
  const pick = list => list[Math.floor(next() * list.length)];
  const between = ([low, high]) => low + Math.floor(next() * (high - low + 1));
  const capacity = between(kind.capacity);
  const title = `${kind.name} ${pick(QUALITIES)} à ${place.town} — test ${String(n + 1).padStart(4, '0')}`;
  const nightlyPrice = free ? null : Math.round(between(kind.price) / 100) * 100;
  const cleaningFee = free ? 0 : pick([0, 0, 2000, 3000, 4000, 5000]);
  const cancellationPolicy = policy ?? pick(POLICIES);
  return {
    title,
    place,
    setting,
    body: {
      title,
      city: place.town,
      country: 'FR',
      currency: 'EUR',
      defaultLanguage: 'fr',
      capacity,
      nightlyPrice,
      cleaningFee,
      cancellationPolicy,
      description: `${kind.name} de test pour ${capacity} personne${capacity > 1 ? 's' : ''}, près de ${place.town} (${place.code}). Annonce de test : visible des comptes de test seulement, jamais payée par carte.`,
      bedrooms: kind.bedrooms,
      beds: Math.max(1, Math.ceil(capacity / 2)),
      bathrooms: capacity > 5 ? 2 : 1,
    },
    // Around the town, up to about 12 km away, so that a search around a point finds several.
    location: {
      latitude: Number((place.latitude + (next() - 0.5) * 0.22).toFixed(5)),
      longitude: Number((place.longitude + (next() - 0.5) * 0.3).toFixed(5)),
      postalCode: place.postalCode,
    },
    amenities: AMENITIES.filter(() => next() < 0.45),
    mode: free || next() < 0.35 ? 'request' : 'instant',
    free: free ? { free: true, maxNights: between([1, 7]) } : null,
    pets: next() < 0.3,
    photo: photoOf(setting, n),
    touristTax: free ? null : TOURIST_TAX[setting],
  };
}

/** The n-th listing around a chef-lieu: its département in turn, a kind, a price, a mode; one in twelve is hosted for free. */
function chefLieuListing(n) {
  const next = random(n + 1);
  const place = PLACES[n % PLACES.length];
  const kind = KINDS[Math.floor(next() * KINDS.length)];
  return listingOf(n, { place, setting: settingOf(place, kind), kind, free: n % 12 === 5, next });
}

/**
 * The i-th listing of a tourist town: six kinds in turn from the town's own, every policy twice, the third hosted for free, so that a
 * search there finds paid and free places to sort by price.
 */
function touristListing(n, town, t, i) {
  const next = random(n + 1);
  const kind = KINDS[(t + i) % KINDS.length];
  return listingOf(n, { place: town, setting: town.setting, kind, policy: POLICIES[i % 3], free: i === 2, next });
}

/** Every test listing, in the order they are numbered. */
export function catalogue() {
  const listings = [];
  for (let n = 0; n < CHEF_LIEU_LISTINGS; n++) listings.push(chefLieuListing(n));
  TOURIST_TOWNS.forEach((town, t) => {
    for (let i = 0; i < PER_TOURIST_TOWN; i++) listings.push(touristListing(listings.length, town, t, i));
  });
  return listings;
}
