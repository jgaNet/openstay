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
 * A stage: where the members sleep, from `checkIn` to `checkOut` (YYYY-MM-DD, the day of departure), and the booking attached to it,
 * if any; `bookingCancelled` once Booking said that booking was cancelled (the stage stays, with its visits).
 */
export interface TripStage {
  id: string;
  place: TripPlace;
  checkIn: string;
  checkOut: string;
  bookingId: string | null;
  bookingCancelled: boolean;
  addedBy: string;
}

/** Something to see or do on a day of the trip; `time` is HH:MM, local to the place, `duration` in minutes. */
export interface TripVisit {
  id: string;
  title: string;
  day: string;
  time: string | null;
  duration: number | null;
  place: TripPlace | null;
  note: string | null;
  url: string | null;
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

/** A visit as a caller gives it. */
export interface VisitInput {
  title: string;
  day: string;
  time?: string | null;
  duration?: number | null;
  place?: PlaceInput | null;
  note?: string | null;
  url?: string | null;
}

/** The most a trip holds (the trips storm). */
export const TRIP_LIMITS = { days: 60, stages: 20, visits: 300, members: 20 } as const;
