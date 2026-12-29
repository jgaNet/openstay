/** A place, by the name people say it by, with its coordinates when someone knows them (ADR 179). */
export interface TripPlace {
  name: string;
  lat: number | null;
  lng: number | null;
}

/**
 * A member of a trip: the account, when it joined, and its own calendar link's secret; where they set out from to reach the
 * first stage and where they go after the last (`startPlace`, `endPlace`), each their own and unknown until they say it.
 */
export interface TripMember {
  accountId: string;
  joinedAt: string;
  calendarSecret: string;
  startPlace?: TripPlace | null;
  endPlace?: TripPlace | null;
  /** How they travel to the first stage and from the last, and at what time (HH:MM) they set off on each: their own too. */
  startMode?: JourneyMode | null;
  startTime?: string | null;
  endMode?: JourneyMode | null;
  endTime?: string | null;
}

/** How a member travels to the trip and back (the storm journey-ends). */
export const JOURNEY_MODES = ['car', 'train', 'plane', 'bus', 'boat', 'bike', 'walk'] as const;
export type JourneyMode = (typeof JOURNEY_MODES)[number];

/** A member's way in and out of the trip, as they last said it: each part null until said. */
export interface JourneyEnds {
  startPlace: TripPlace | null;
  startMode: JourneyMode | null;
  startTime: string | null;
  endPlace: TripPlace | null;
  endMode: JourneyMode | null;
  endTime: string | null;
}

/** A member's way in and out of the trip, as they say it: a part left out keeps it, null forgets it. */
export interface JourneyEndsInput {
  startPlace?: PlaceInput | null;
  startMode?: string | null;
  startTime?: string | null;
  endPlace?: PlaceInput | null;
  endMode?: string | null;
  endTime?: string | null;
}

/**
 * A stay booked outside Akoste for a stage's nights (a hotel booked elsewhere, friends, a campsite), as the members say it: each
 * part optional, since « c'est réservé » alone is enough to say it.
 */
export interface StageBookedElsewhere {
  name: string | null;
  address: string | null;
  reference: string | null;
}

/**
 * A stage: where the members sleep, from `checkIn` to `checkOut` (YYYY-MM-DD, the day of departure), and the booking attached to it,
 * if any; `bookingCancelled` once Booking said that booking was cancelled (the stage stays, with its visits). `bookedElsewhere`
 * when its nights were booked outside Akoste; a stage has one or the other, never both. `guide`: what is worth knowing there
 * (the place, what to taste, how to get about), written by a member or their assistant; plain text, null when none is.
 */
export interface TripStage {
  id: string;
  place: TripPlace;
  checkIn: string;
  checkOut: string;
  bookingId: string | null;
  bookingCancelled: boolean;
  bookedElsewhere: StageBookedElsewhere | null;
  guide: string | null;
  addedBy: string;
}

/**
 * What a visit is, as its icon and its colour show it: a meal, a walk, a museum or a monument, nature (a lake, a beach, a
 * view), an activity, a market or shops, a journey, or something else. A visit kept before it had one is `other`.
 */
export const VISIT_KINDS = ['meal', 'walk', 'culture', 'nature', 'activity', 'shopping', 'transport', 'other'] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];

/**
 * Whether a visit needs booking: `none` (nothing to book, a walk, a view), `needed` (a table, a ticket, a guided tour still to book) or
 * `booked`, with its reference when there is one. A visit kept before visits said so is `none`.
 */
export const VISIT_RESERVATIONS = ['none', 'needed', 'booked'] as const;
export type VisitReservation = (typeof VISIT_RESERVATIONS)[number];

/** Something to see or do on a day of the trip; `time` is HH:MM, local to the place, `duration` in minutes. */
/** A day a visit can be done on, with its hours that day: from `opens` to `closes`, either unknown (the storm fresh-proposals). */
export interface VisitHours {
  day: string;
  opens: string | null;
  closes: string | null;
}

export interface TripVisit {
  id: string;
  title: string;
  kind: VisitKind;
  day: string;
  time: string | null;
  duration: number | null;
  place: TripPlace | null;
  note: string | null;
  url: string | null;
  reservation: VisitReservation;
  reservationRef: string | null;
  /**
   * When it can be done, as its source gave it when it was kept: the days and their hours it is moved within (the storm
   * fresh-proposals). None for a visit written by hand, or kept before it was known: it moves to any day of the trip.
   */
  window?: VisitHours[] | null;
  /** Whether a member marked it done (a step of the day validated); a visit saved before it could be marked is not done. */
  done?: boolean;
  /** Its guide, read step by step on the spot; none until a member or their assistant writes one. */
  guide?: VisitGuide | null;
  addedBy: string;
}

/** One step of a visit's guide: where to stand or what to look at, and what is worth knowing there. */
export interface VisitGuideStep {
  title: string;
  text: string;
}

/** Where what a guide says was checked: a page anyone can open. */
export interface VisitGuideSource {
  title: string | null;
  url: string;
}

/**
 * A visit's guide (storm visit-guide): its steps in the order of the visit, each with what is worth knowing there (its history,
 * what to see, what to know), and the sources what it says was checked in, one at least.
 */
export interface VisitGuide {
  steps: VisitGuideStep[];
  sources: VisitGuideSource[];
}

/**
 * A visit proposed to the members of a trip (ADR 189), not yet kept: proposed for a stage, with a day or to be chosen on one when it
 * is kept, the reason it is proposed, who proposed it and, when an assistant did so for them, its name. A member keeps it, and it
 * becomes a visit, or passes it, and it is gone.
 */
export interface TripSuggestion {
  id: string;
  stageId: string;
  title: string;
  kind: VisitKind;
  day: string | null;
  time: string | null;
  duration: number | null;
  place: TripPlace | null;
  note: string | null;
  url: string | null;
  reason: string;
  suggestedBy: string;
  assistant: string | null;
}

/** Where something to do was found (ADR 193): the source that gave it (DATAtourisme, the assistant, the site) and its id there, if any. */
export interface EntrySource {
  provider: string;
  externalId: string | null;
}

/**
 * A visit that came from a member's agenda (ADR 193): who attached it, and where it was found. It goes back to that member's agenda
 * when it is detached by them, or when the trip is deleted.
 */
export interface AgendaOrigin {
  visitId: string;
  accountId: string;
  source: EntrySource | null;
}

/**
 * A proposal of a stage a member passed (the storm fresh-proposals): an event or a place to visit, named by its source's id, which
 * that member is not proposed again on that stage; the other members still are.
 */
export interface PassedProposal {
  accountId: string;
  stageId: string;
  proposalId: string;
  at: string;
}

/** A trip as it is kept, with the version it was read at; `from` is its first day, `to` its last (the last departure). */
export interface TripSnapshot {
  id: string;
  version: number;
  name: string;
  ownerId: string;
  from: string;
  to: string;
  invitation: string;
  members: TripMember[];
  stages: TripStage[];
  visits: TripVisit[];
  suggestions: TripSuggestion[];
  /** The visits that came from an agenda (ADR 193); none in a trip saved before agendas. */
  fromAgendas?: AgendaOrigin[];
  /** The proposals its members passed; none in a trip saved before a pass was kept. */
  passed?: PassedProposal[];
  /** When its last invitations by email were sent, ISO instants, the last ten at most (ADR 237); none before they were kept. */
  invitationsSent?: string[];
  deleted: boolean;
  createdAt: string;
}

/** A place as a caller gives it. */
export interface PlaceInput {
  name: string;
  lat?: number | null;
  lng?: number | null;
}

/** A stage as a caller gives it. */
export interface StageInput {
  place: PlaceInput;
  checkIn: string;
  checkOut: string;
}

/** A stay booked elsewhere, as a caller gives it. */
export interface BookedElsewhereInput {
  name?: string | null;
  address?: string | null;
  reference?: string | null;
}

/** A visit as a caller gives it. */
export interface VisitInput {
  title: string;
  kind?: string | null;
  day: string;
  time?: string | null;
  duration?: number | null;
  place?: PlaceInput | null;
  note?: string | null;
  url?: string | null;
  reservation?: string | null;
  reservationRef?: string | null;
  /** The days and hours it can be done in, as its source gives them; kept with it, never changed. */
  window?: VisitHours[] | null;
  /** Its guide, replaced whole; null removes it. */
  guide?: VisitGuideInput | null;
}

/** A visit's guide as a caller gives it. */
export interface VisitGuideInput {
  steps: { title: string; text: string }[];
  sources: { title?: string | null; url: string }[];
}

/** A visit proposed, as a caller gives it: for a stage, a day or none, and the reason it is proposed. */
export interface SuggestionInput {
  stageId: string;
  title: string;
  kind?: string | null;
  day?: string | null;
  time?: string | null;
  duration?: number | null;
  place?: PlaceInput | null;
  note?: string | null;
  url?: string | null;
  reason: string;
}

/** The most a trip holds (the trips storm), and the most visits proposed it keeps waiting (ADR 189). */
export const TRIP_LIMITS = {
  days: 60,
  stages: 20,
  visits: 300,
  members: 20,
  suggestions: 60,
  passed: 1000,
  window: 62,
  invitationsPerDay: 10,
} as const;
