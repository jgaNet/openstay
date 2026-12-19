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
