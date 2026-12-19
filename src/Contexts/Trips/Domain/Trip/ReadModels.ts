import { StageBookedElsewhere, TripPlace, TripStage, TripVisit } from './DTOs';
import { TripPhase, TripProblem } from './TripNow';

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
  visits: TripVisit[];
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
  visits: TripVisit[];
  weather: TripWeatherView | null;
  weatherMissing: string | null;
  problems: TripProblem[];
}
