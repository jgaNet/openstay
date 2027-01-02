import { JourneyMode, StageBookedElsewhere, TripPlace, TripStage, TripSuggestion, TripVisit, VisitKind } from './DTOs';
import { TripPhase, TripProblem } from './TripNow';
import { VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

/** A visit as its trip is read: what it is, and what its guide is if it has one, never the guide's text (ADR 238). */
export type TripVisitView = TripVisit & {
  guide: VisitGuideSummary | null;
  /** The reader's own reminder before it, in minutes (the storm visit-reminders), where the view is the reader's. */
  reminder?: number | null;
};

/** A trip in a member's list. */
export interface TripSummaryView {
  id: string;
  name: string;
  from: string;
  to: string;
  ownerId: string;
  stages: number;
  visits: number;
  members: number;
}

/** A member as a trip shows them: the name Accounts gives, or null. */
export interface TripMemberView {
  accountId: string;
  name: string | null;
  owner: boolean;
  joinedAt: string;
  /** Where they set out from to reach the first stage, and where they go after the last: their own, null until they say it. */
  startPlace: TripPlace | null;
  /** How they travel each way and at what time they set off (HH:MM): null until they say it. */
  startMode: JourneyMode | null;
  startTime: string | null;
  endPlace: TripPlace | null;
  endMode: JourneyMode | null;
  endTime: string | null;
}

/** The booking of a stage as the trip shows it, from Booking's and Listings' read models; null fields when they are not read. */
export interface StageBookingView {
  id: string;
  status: string | null;
  cancelled: boolean;
  listingId: string | null;
  listingTitle: string | null;
}

/** A stage as a trip shows it. */
export interface TripStageView {
  id: string;
  place: TripPlace;
  checkIn: string;
  checkOut: string;
  nights: number;
  addedBy: string;
  booking: StageBookingView | null;
  bookedElsewhere: StageBookedElsewhere | null;
  /** What is worth knowing there, written by a member or their assistant; null when none is. */
  guide: string | null;
}

/** A trip as its members read it, its stages in order of arrival, its visits by day and time. */
export interface TripView {
  id: string;
  name: string;
  from: string;
  to: string;
  ownerId: string;
  invitation: string;
  /** The page the invitation opens: whoever opens it signed in joins. */
  invitationUrl: string;
  createdAt: string;
  members: TripMemberView[];
  stages: TripStageView[];
  visits: TripVisitView[];
  /** The visits proposed and waiting for a member to keep or pass them (ADR 189), in the order they were proposed. */
  suggestions: TripSuggestion[];
  /** Each member's review of the trip (the storm trip-review), the earliest first; a member who gave none is not there. */
  reviews: TripReviewView[];
  /** Its public link, while it is shared (the storm trip-review): the key anyone reads it by without signing in; null when it is not. */
  share: { key: string } | null;
}

/** A member's review of the trip, as its members read it. */
export interface TripReviewView {
  accountId: string;
  rating: number;
  comment: string | null;
  at: string;
}

/**
 * A trip as its public link shows it to anyone (the storm trip-review): its name and days, its stages by their place's name and
 * nights, its visits by day, how many travelled, and its reviews with their authors' names as Akoste shows a traveller to others (a
 * first name and an initial). Nothing private: no account, no email, no booking, no address, no price, no calendar.
 */
export interface SharedTripView {
  name: string;
  from: string;
  to: string;
  stages: { place: string; checkIn: string; checkOut: string; nights: number }[];
  visits: { day: string; time: string | null; title: string; kind: string; place: string | null; done: boolean }[];
  members: number;
  reviews: { rating: number; comment: string | null; at: string; author: string | null }[];
  /** The average of the members' stars, to one decimal, none before anyone reviewed it, and how many did. */
  rating: { average: number | null; count: number };
}

/** A trip as an invitation shows it before one joins. */
export interface TripInvitationView {
  id: string;
  name: string;
  from: string;
  to: string;
  members: number;
}

/** What a member's calendar link reads: the trip's stages and visits, at a moment. */
export interface TripCalendarSource {
  id: string;
  name: string;
  stages: TripStage[];
  visits: TripVisit[];
  /** The reminders of the member whose link it is (the storm visit-reminders): minutes before a visit's time, by its id. */
  reminders?: Record<string, number>;
}

/** The weather where the trip is now (ADR 188): the place it is for, its time zone, its days left in the trip and its next hours. */
export interface TripWeatherView {
  place: string;
  timeZone: string;
  days: {
    day: string;
    sky: string;
    minC: number;
    maxC: number;
    rainChance: number | null;
    windKmh: number | null;
    sunrise: string | null;
    sunset: string | null;
  }[];
  hours: { time: string; sky: string; temperatureC: number; rainChance: number | null }[];
  /**
   * The forecast where each next stage is, on its own days: a stage the trip reaches within the days a forecast covers, at its own
   * place, for the days from its arrival to the day before it is left. A stage whose forecast could not be read is left out.
   */
  stages: { stageId: string; place: string; days: TripWeatherView['days'] }[];
}

/**
 * A trip now, as a member asks what to do (the trips storm): the day and, where the weather says it, the local time where the trip is;
 * where the day falls in it; tonight's stage and the next one; the day's visits; the weather, or the name of what kept it from being
 * read; and what is left to settle from that day on.
 */
export interface TripNowView {
  trip: { id: string; name: string; from: string; to: string };
  today: string;
  localTime: string | null;
  timeZone: string | null;
  phase: TripPhase;
  stage: TripStageView | null;
  nextStage: TripStageView | null;
  /** The stage left that day (its last night was the night before), or null: its departure is part of the day. */
  leaving: TripStageView | null;
  visits: TripVisitView[];
  weather: TripWeatherView | null;
  weatherMissing: string | null;
  problems: TripProblem[];
}

/**
 * An event proposed for a stage (ADR 189), for its members to keep or pass: what it is, the kind of visit it would be, its days, the
 * day and hour it would be kept on, where it takes place and how far from the stage, an image and a page, and who published it.
 */
/** A picture's credit (ADR 190): its author, its licence and its own page. */
export interface ImageCredit {
  author: string | null;
  licence: string | null;
  page: string;
}

/** The forecast of a proposal's day where it is (the storm fresh-proposals): its sky, its lowest and highest temperatures, its chance of rain. */
export interface ProposalWeather {
  sky: string;
  minC: number;
  maxC: number;
  rainChance: number | null;
}

export interface StageEventView {
  id: string;
  title: string;
  summary: string | null;
  kind: VisitKind;
  firstDay: string;
  lastDay: string;
  day: string;
  time: string | null;
  endTime: string | null;
  place: { name: string; lat: number; lng: number };
  distanceKm: number;
  imageUrl: string | null;
  /** Who the picture shows and under which licence, when it was found for the place rather than given by its source (ADR 190). */
  imageCredit: ImageCredit | null;
  url: string | null;
  publisher: string | null;
  /** The days it can still be done on, among those looked at, the day it is proposed on first among them; chosen when it is kept. */
  days: string[];
  /** Started on today, at the place's own time, and not over yet. */
  underway: boolean;
  /** The forecast of its day, for the days a forecast covers; null beyond them or without a forecast. */
  weather: ProposalWeather | null;
  /** Out of doors on a day of rain, showers, freezing rain or storm: proposed after the others of its day, never hidden. */
  wet: boolean;
}

/** The events proposed for a stage, soonest first, and the source they are read from, to be credited where they are shown. */
export interface StageEventsView {
  stage: { id: string; place: string; checkIn: string; checkOut: string };
  from: string;
  to: string;
  events: StageEventView[];
  source: { name: string; licence: string; url: string };
}

/**
 * A place to visit proposed for a stage (ADR 189): a site to see or a place to eat, the kind of visit it would be kept as, where it is
 * and how far, the days of the stay it is open with its hours (every day, without hours, when its hours are not known), and the day
 * it is proposed on — the first of them with nothing planned yet, else the first.
 */
export interface StageSightView {
  id: string;
  title: string;
  summary: string | null;
  kind: VisitKind;
  place: { name: string; lat: number; lng: number };
  distanceKm: number;
  hoursKnown: boolean;
  openDays: { day: string; opens: string | null; closes: string | null }[];
  day: string;
  imageUrl: string | null;
  /** Who the picture shows and under which licence, when it was found for the place rather than given by its source (ADR 190). */
  imageCredit: ImageCredit | null;
  url: string | null;
  publisher: string | null;
  /** The forecast of the day it is proposed on, for the days a forecast covers; null beyond them or without a forecast. */
  weather: ProposalWeather | null;
  /** Out of doors on a day of rain, showers, freezing rain or storm: proposed after the others, never hidden. */
  wet: boolean;
}

/** The places to visit proposed for a stage, nearest first, the days of the stay, and their source, to be credited. */
export interface StageSightsView {
  stage: { id: string; place: string; checkIn: string; checkOut: string };
  from: string;
  to: string;
  days: string[];
  sights: StageSightView[];
  source: { name: string; licence: string; url: string };
}
