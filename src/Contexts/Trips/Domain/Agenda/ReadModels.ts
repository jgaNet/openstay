import { EntrySource, TripPlace, VisitHours, VisitReservation } from '@Contexts/Trips/Domain/Trip/DTOs';
import { StageEventView, StageSightView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

/**
 * One thing in a person's calendar (ADR 193): an entry of their own agenda (`entry`), or, read-only there, a visit or a stage of a
 * trip they belong to (`visit`, `stage`). A stage runs from `day` to `endDay`, its departure; `kind` is a visit's kind, or `stage`.
 * `overlaps` names the other things at the same time that day; `planned` and `booked` tell apart what is only planned from what
 * is booked.
 */
export interface AgendaItemView {
  id: string;
  origin: 'entry' | 'visit' | 'stage';
  tripId: string | null;
  tripName: string | null;
  title: string;
  kind: string;
  day: string;
  endDay: string | null;
  time: string | null;
  duration: number | null;
  place: TripPlace | null;
  note: string | null;
  url: string | null;
  reservation: VisitReservation;
  reservationRef: string | null;
  /** The days and hours it can be moved within, as its source gave them; none for a stage, or a thing written by hand. */
  window: VisitHours[] | null;
  booked: boolean;
  source: EntrySource | null;
  overlaps: string[];
  /** What the guide of an entry of the caller's own is, when it has one (ADR 243); null for a visit or a stage of a trip. */
  guide: VisitGuideSummary | null;
}

/** A trip as a calendar names it, to attach an entry to: only those not over by `from`. */
export interface AgendaTripView {
  id: string;
  name: string;
  from: string;
  to: string;
}

/** A person's calendar from a day to another (to: null, to the end): today, from Akoste's one clock, and its things, by day and time. */
export interface AgendaView {
  today: string;
  from: string;
  to: string | null;
  items: AgendaItemView[];
  trips: AgendaTripView[];
  entries: number;
}

/**
 * Things to do found around a point, without a trip (ADR 193): the events on the days asked and the places to visit open on them,
 * each as a stage's proposals are (ADR 189), and the source they are read from, to be credited where they are shown.
 */
export interface ActivitySearchView {
  place: { name: string | null; lat: number; lng: number };
  from: string;
  to: string;
  days: string[];
  events: StageEventView[];
  sights: StageSightView[];
  source: { name: string; licence: string; url: string };
}

/** A place a walk tells when the walker passes by (ADR 245): a site Akoste knows, with its point and what its source says of it. */
export interface WalkPlaceView {
  id: string;
  title: string;
  kind: string;
  summary: string | null;
  place: { name: string; lat: number; lng: number };
  imageUrl: string | null;
  url: string | null;
}

/** The places around a walker, the nearest first. */
export interface WalkPlacesView {
  places: WalkPlaceView[];
  source: { name: string; licence: string; url: string };
}
