/** A place, by the name people say it by, with its coordinates when someone knows them (ADR 179). */
export interface TripPlace {
  name: string;
  lat: number | null;
  lng: number | null;
}

/** A member of a trip: the account, when it joined, and its own calendar link's secret. */
export interface TripMember {
  accountId: string;
  joinedAt: string;
  calendarSecret: string;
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
 * when its nights were booked outside Akoste; a stage has one or the other, never both.
 */
export interface TripStage {
  id: string;
  place: TripPlace;
  checkIn: string;
  checkOut: string;
  bookingId: string | null;
  bookingCancelled: boolean;
  bookedElsewhere: StageBookedElsewhere | null;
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
  addedBy: string;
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
}

/** The most a trip holds (the trips storm). */
export const TRIP_LIMITS = { days: 60, stages: 20, visits: 300, members: 20 } as const;
