import { VisitKind } from './DTOs';

/** How far around a stage's place its events are looked for, in kilometres. */
export const EVENTS_AROUND_KM = 15;

/** The most events proposed for a stage. */
export const EVENTS_PROPOSED = 30;

/** The kind of visit an event becomes, from the source's classes: a show is culture, a market shopping, a meal a meal. */
const KINDS: [VisitKind, string[]][] = [
  ['meal', ['GastronomicEvent', 'TastingProvider']],
  ['shopping', ['Market', 'SaleEvent', 'FairOrShow', 'GarageSale', 'Fair']],
  ['nature', ['NatureEvent']],
  ['activity', ['SportsEvent', 'SportsCompetition', 'TrainingWorkshop', 'GameEvent']],
  ['walk', ['WalkingTour', 'Visit']],
  ['culture', ['CulturalEvent', 'Concert', 'Festival', 'ShowEvent', 'TheaterEvent', 'Exhibition', 'ScreeningEvent', 'Conference', 'DanceEvent', 'TraditionalCelebration', 'ReligiousEvent', 'Carnival']],
]; // prettier-ignore

export function visitKindOf(classes: readonly string[]): VisitKind {
  for (const [kind, names] of KINDS) if (classes.some(name => names.includes(name))) return kind;
  return 'activity';
}

/** The day an event is proposed on: its first day within the stage, from `from` (today or the stage's arrival) to `to`. */
export function proposedDay(firstDay: string, from: string): string {
  return firstDay > from ? firstDay : from;
}

/** How far apart two points are along the Earth's surface, in kilometres, to one decimal. */
export function kilometresApart(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const radians = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * radians) / 2) ** 2 +
    Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(((b.lng - a.lng) * radians) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}

/** How far around a stage's place its places to visit are looked for, in kilometres: the sites, and the places to eat. */
export const SIGHTS_AROUND_KM = 10;
export const FOOD_AROUND_KM = 3;
/** How many times wider each circle is when the traveller asks to look farther (the owner, 1 January 2027). */
export const WIDER_SEARCH = 3;

/** The most sites, and the most places to eat, proposed for a stage. */
export const SIGHTS_PROPOSED = 20;
export const FOOD_PROPOSED = 10;

/**
 * The classes of places proposed (DATAtourisme's): the sites to see — culture, heritage, nature, parks — and the places to eat. A
 * place of any of them is proposed; a place is kept as a meal when it is a place to eat, nature or an activity by its classes.
 */
export const SIGHT_CLASSES = {
  sites: ['CulturalSite', 'NaturalHeritage', 'ParkAndGarden', 'PointOfView', 'Beach', 'ZooAnimalPark', 'ThemePark'],
  food: ['Restaurant', 'GourmetRestaurant', 'BistroOrWineBar', 'FarmhouseInn', 'CafeOrTeahouse', 'BoatRestaurant', 'MountainRestaurant'],
} as const; // prettier-ignore

const NATURE = ['NaturalHeritage', 'ParkAndGarden', 'PointOfView', 'Beach', 'NaturalPark'];
const LEISURE = ['ZooAnimalPark', 'ThemePark', 'AdventurePark'];

export function sightKindOf(classes: readonly string[]): VisitKind {
  if (classes.some(name => (SIGHT_CLASSES.food as readonly string[]).includes(name))) return 'meal';
  if (classes.some(name => NATURE.includes(name))) return 'nature';
  if (classes.some(name => LEISURE.includes(name))) return 'activity';
  return 'culture';
}

/**
 * When a place is open, as its source says: a period (`from` and `through` days, either open-ended), the days of the week it holds
 * for (0 Sunday to 6 Saturday; none for every day), and its hours (HH:MM, either unknown).
 */
export interface OpeningHours {
  from: string | null;
  through: string | null;
  weekdays: number[];
  opens: string | null;
  closes: string | null;
}

/**
 * Whether a place is open on a day, by its opening hours: null when its hours are not known (none given), otherwise open or not and
 * its hours that day (the earliest opening and the latest closing of the periods that hold).
 */
export function openingOn(
  hours: readonly OpeningHours[],
  day: string,
): { open: boolean; opens: string | null; closes: string | null } | null {
  if (!hours.length) return null;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const holding = hours.filter(
    h =>
      (!h.from || h.from <= day) &&
      (!h.through || day <= h.through) &&
      (!h.weekdays.length || h.weekdays.includes(weekday)),
  );
  if (!holding.length) return { open: false, opens: null, closes: null };
  const earliest = (values: (string | null)[], pick: (a: string, b: string) => boolean) =>
    values.reduce<string | null>((best, value) => (value && (!best || pick(value, best)) ? value : best), null);
  return {
    open: true,
    opens: earliest(
      holding.map(h => h.opens),
      (a, b) => a < b,
    ),
    closes: earliest(
      holding.map(h => h.closes),
      (a, b) => a > b,
    ),
  };
}

/** The days from one to another, both included, as YYYY-MM-DD. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); days.length < 400; at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    if (day > to) break;
    days.push(day);
  }
  return days;
}

const LOWER_WORDS = new Set([
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'et',
  'en',
  'au',
  'aux',
  'sur',
  'sous',
  'à',
  'a',
  'of',
  'the',
  'and',
]);

/**
 * A name as a person writes it (ADR 190): sources often write a place's name in capitals (« COL DE PEYRESOURDE »); such a name is
 * written with a capital to each word but the small ones (« Col de Peyresourde »), and after an apostrophe (« Lac d'Oô »). A name
 * written otherwise is kept as it is.
 */
export function tidyTitle(title: string): string {
  const trimmed = title.trim();
  if (!/\p{Lu}/u.test(trimmed) || trimmed !== trimmed.toUpperCase()) return trimmed;
  return trimmed
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((word, index) => {
      if (!word.trim() || word === '-') return word;
      if (index > 0 && LOWER_WORDS.has(word)) return word;
      const elided = /^([ldjn]['’])(\p{L})(.*)$/u.exec(word);
      if (elided) return (index > 0 ? elided[1] : elided[1].toUpperCase()) + elided[2].toUpperCase() + elided[3];
      return word.replace(/^(\p{L})/u, letter => letter.toUpperCase());
    })
    .join('');
}
