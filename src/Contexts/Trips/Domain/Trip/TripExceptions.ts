import { Exception } from '@Architecture/Domain';

const refusal = (type: string, message: string, context: Record<string, unknown> = {}) => ({
  service: 'Trips',
  type,
  message,
  context,
});

/** A trip's name is 1 to 120 characters, and not only spaces. */
export class InvalidTripName extends Exception {
  constructor(length: number) {
    super(refusal('InvalidTripName', 'A trip is named in 1 to 120 characters', { length }));
  }
}

/** A trip's days are real days, its first before or on its last, from Akoste's today on at its creation. */
export class InvalidTripDates extends Exception {
  constructor(from: string, to: string) {
    super(
      refusal('InvalidTripDates', 'A trip runs from a day to a later or the same day, given as YYYY-MM-DD', {
        from,
        to,
      }),
    );
  }
}

/** A trip lasts at most 60 days, from its first arrival to its last departure. */
export class TripTooLong extends Exception {
  constructor(days: number) {
    super(refusal('TripTooLong', 'A trip lasts at most 60 days', { days }));
  }
}

/** A stage is a place named in 1 to 120 characters, with real coordinates if any, for one night or more. */
export class InvalidStage extends Exception {
  constructor(reason: string) {
    super(refusal('InvalidStage', `A stage is a named place and at least one night: ${reason}`, { reason }));
  }
}

/** Where a member sets out from, or goes after the trip, is a place named in 1 to 120 characters, with real coordinates if any. */
export class InvalidJourneyEnd extends Exception {
  constructor(reason: string) {
    super(
      refusal(
        'InvalidJourneyEnd',
        `Where you set out from and where you go after the trip are named places: ${reason}`,
        { reason },
      ),
    );
  }
}

/** A reminder before a visit is 15, 30 or 60 minutes before its time (the storm visit-reminders), or none. */
export class InvalidReminder extends Exception {
  constructor(minutes: number) {
    super(
      refusal('InvalidReminder', 'A reminder is 15, 30 or 60 minutes before the visit, or none', {
        minutes,
        allowed: [15, 30, 60],
      }),
    );
  }
}

/** Two stages of a trip do not share a night. */
export class StagesOverlap extends Exception {
  constructor(checkIn: string, checkOut: string) {
    super(refusal('StagesOverlap', 'Two stages of a trip do not share a night', { checkIn, checkOut }));
  }
}

/** A stage, or a visit, falls within the trip's days. */
export class StageOutsideTrip extends Exception {
  constructor(checkIn: string, checkOut: string) {
    super(refusal('StageOutsideTrip', "A stage falls within the trip's days", { checkIn, checkOut }));
  }
}

/** A trip holds at most 20 stages. */
export class TooManyStages extends Exception {
  constructor() {
    super(refusal('TooManyStages', 'A trip holds at most 20 stages'));
  }
}

/** A trip holds at most 300 visits. */
export class TooManyVisits extends Exception {
  constructor() {
    super(refusal('TooManyVisits', 'A trip holds at most 300 visits'));
  }
}

/** A trip has at most 20 members. */
export class TripFull extends Exception {
  constructor() {
    super(refusal('TripFull', 'A trip has at most 20 members'));
  }
}

/** A visit is titled in 1 to 120 characters, at an HH:MM time if any, for 1 to 1,440 minutes, with a note of at most 2,000 characters and an http(s) link. */
export class InvalidVisit extends Exception {
  constructor(reason: string) {
    super(refusal('InvalidVisit', `A visit is a title, a day and what is optional about it: ${reason}`, { reason }));
  }
}

/** A visit's day is a day of the trip. */
export class VisitOutsideTrip extends Exception {
  constructor(day: string) {
    super(refusal('VisitOutsideTrip', "A visit's day is a day of the trip", { day }));
  }
}

/** A visit kept with the days and hours it can be done in is on one of those days, within its hours (the storm fresh-proposals). */
export class VisitOutsideItsHours extends Exception {
  constructor(day: string, time: string | null) {
    super(refusal('VisitOutsideItsHours', 'A visit is on a day and at a time it can be done', { day, time }));
  }
}

/**
 * A visit is moved only to a moment still to come at the place: not to a day already gone there, nor, that day, to an hour already
 * past. Kept on the day with no hour, it is still to come.
 */
export class VisitInThePast extends Exception {
  constructor(day: string, time: string | null) {
    super(refusal('VisitInThePast', 'A visit is moved to a moment still to come', { day, time }));
  }
}

/** A trip sends ten invitations by email a day at most, by Akoste's day (ADR 237): so that it is no way to mail strangers. */
export class TooManyInvitations extends Exception {
  constructor() {
    super(refusal('TooManyInvitations', 'A trip sends at most 10 invitations by email a day'));
  }
}

/** Only a member reads or changes a trip; to anyone else it does not exist. */
export class NotATripMember extends Exception {
  constructor() {
    super(refusal('NotATripMember', 'Only a member of the trip reads or changes it'));
  }
}

/** Only the owner of a trip removes a member, renews its invitation or deletes it. */
export class NotTheTripOwner extends Exception {
  constructor() {
    super(refusal('NotTheTripOwner', 'Only the owner of the trip does that'));
  }
}

/** The owner of a trip does not leave it: they delete it. */
export class OwnerCannotLeave extends Exception {
  constructor() {
    super(refusal('OwnerCannotLeave', 'The owner of a trip deletes it rather than leave it'));
  }
}

/** A booking is attached by its own traveller. */
export class NotYourBooking extends Exception {
  constructor(bookingId: string) {
    super(refusal('NotYourBooking', 'A booking is attached by its own traveller', { bookingId }));
  }
}

/** A booking is attached to a stage of the same dates. */
export class BookingDatesDiffer extends Exception {
  constructor(bookingId: string) {
    super(refusal('BookingDatesDiffer', "A booking is attached to a stage of the booking's dates", { bookingId }));
  }
}

/** A booking is attached to one stage of a trip. */
export class BookingAlreadyAttached extends Exception {
  constructor(bookingId: string) {
    super(refusal('BookingAlreadyAttached', 'This booking is already attached to a stage of the trip', { bookingId }));
  }
}

/** A stage booked on Akoste is not also booked elsewhere: its booking is detached first. */
export class StageBookedOnAkoste extends Exception {
  constructor(bookingId: string) {
    super(
      refusal(
        'StageBookedOnAkoste',
        'A stage with an Akoste booking is not booked elsewhere: detach the booking first',
        {
          bookingId,
        },
      ),
    );
  }
}

/** No weather forecast is configured: the trip's « now » is answered without the weather (ADR 188). */
export class WeatherNotConfigured extends Exception {
  constructor() {
    super(refusal('WeatherNotConfigured', 'No weather forecast is configured on this server'));
  }
}

/** The weather forecast did not answer, or answered what it is not read as: the trip's « now » is answered without it (ADR 188). */
export class WeatherUnavailable extends Exception {
  constructor(reason: string) {
    super(refusal('WeatherUnavailable', `The weather forecast is unavailable: ${reason}`, { reason }));
  }
}

/** A stage whose place has no coordinates: the events around it cannot be looked for (ADR 189). */
export class StageNotLocated extends Exception {
  constructor(stageId: string) {
    super(
      refusal('StageNotLocated', 'The stage has no coordinates: locate its place to look for events around it', {
        stageId,
      }),
    );
  }
}

/** No source of events and places to visit is configured on this server (neither a DATAtourisme key nor its files, ADR 189). */
export class TourismNotConfigured extends Exception {
  constructor() {
    super(refusal('TourismNotConfigured', 'No source of events and places to visit is configured on this server'));
  }
}

/**
 * The source of events and places did not answer, answered what it is not read as, or is still loading its files; the proposals may
 * be asked again (ADR 189).
 */
export class TourismUnavailable extends Exception {
  constructor(reason: string) {
    super(refusal('TourismUnavailable', `The source of events and places is unavailable: ${reason}`, { reason }));
  }
}

/** A visit proposed is for a day outside its stage's days, from its arrival to its departure (ADR 189). */
export class SuggestionOutsideStage extends Exception {
  constructor(day: string) {
    super(refusal('SuggestionOutsideStage', `A visit proposed falls within its stage's days, not on ${day}`, { day }));
  }
}

/** A trip keeps at most 60 visits proposed and not yet kept or passed (ADR 189). */
export class TooManySuggestions extends Exception {
  constructor() {
    super(refusal('TooManySuggestions', 'A trip keeps at most 60 visits proposed: keep or pass some first'));
  }
}

/** A proposal passed is named by its source's id: 1 to 200 letters, digits, dots, colons, dashes or underscores. */
export class InvalidProposal extends Exception {
  constructor(reason: string) {
    super(refusal('InvalidProposal', `The proposal passed is not valid: ${reason}`, { reason }));
  }
}

/** A visit proposed says why, in 1 to 500 characters (ADR 189). */
export class InvalidSuggestion extends Exception {
  constructor(reason: string) {
    super(refusal('InvalidSuggestion', `The visit proposed is not valid: ${reason}`, { reason }));
  }
}

/** A stage moved as its neighbour's arrival or departure keeps a night at least (ADR 228). */
export class StageTooShort extends Exception {
  constructor(stageId: string) {
    super(refusal('StageTooShort', 'A stage keeps at least one night when a neighbour moves', { stageId }));
  }
}

/** No route service configured for a mode (`OPENROUTESERVICE_API_KEY` unset, ADR 229): the legs are estimated as the crow flies. */
export class RoutesNotConfigured extends Exception {
  constructor(mode: string) {
    super(refusal('RoutesNotConfigured', 'No route service is configured on this server for this mode', { mode }));
  }
}

/** The route service did not answer, or answered what it is not read as: the legs are estimated as the crow flies (ADR 229). */
export class RoutesUnavailable extends Exception {
  constructor(reason: string) {
    super(refusal('RoutesUnavailable', `The route service is unavailable: ${reason}`, { reason }));
  }
}

/** A journey between stages names 2 to 10 points, each a latitude and a longitude, and one of the modes (ADR 229). */
export class InvalidLegs extends Exception {
  constructor(reason: string) {
    super(refusal('InvalidLegs', `A journey's legs ${reason}`, { reason }));
  }
}

/** A day other than Akoste's today is read only by a test account (ADR 230, ADR 212): to anyone else, a trip's « now » is today. */
export class AsOfForTestersOnly extends Exception {
  constructor() {
    super(refusal('AsOfForTestersOnly', "Only a test account reads a trip's « now » on another day"));
  }
}

/** The day a trip's « now » is read on is a day (YYYY-MM-DD) or a time (YYYY-MM-DDTHH:MM, UTC) (ADR 230). */
export class InvalidAsOf extends Exception {
  constructor(asOf: string) {
    super(refusal('InvalidAsOf', 'The day asked is YYYY-MM-DD, or YYYY-MM-DDTHH:MM in UTC', { asOf }));
  }
}

/** A trip is reviewed, and shared by a public link, from its last day on, by Akoste's day (the storm trip-review). */
export class TripNotOverYet extends Exception {
  constructor(lastDay: string) {
    super(refusal('TripNotOverYet', 'A trip is reviewed and shared from its last day on', { lastDay }));
  }
}

/** A trip is rated with a whole number of stars, from 1 to 5 (the storm trip-review). */
export class InvalidTripRating extends Exception {
  constructor() {
    super(refusal('InvalidTripRating', 'A trip is rated from 1 to 5 stars'));
  }
}

/** A comment on a trip is at most 2000 characters (the storm trip-review). */
export class TripCommentTooLong extends Exception {
  constructor(length: number) {
    super(refusal('TripCommentTooLong', 'A comment on a trip is at most 2000 characters', { length, max: 2000 }));
  }
}
