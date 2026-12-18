import { TripPlace, TripStage, TripVisit } from './DTOs';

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
