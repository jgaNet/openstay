import { DomainEvent } from '@Architecture/Domain';

type TripFact = { tripId: string; by: string; at: string };

/** A trip was created by its owner, with the stages it was given. */
export class TripCreatedEvent extends DomainEvent<
  TripFact & { name: string; from: string; to: string; stages: number }
> {}
/** A trip's name or days changed. */
export class TripChangedEvent extends DomainEvent<TripFact & { name: string; from: string; to: string }> {}
/** A trip was deleted by its owner. */
export class TripDeletedEvent extends DomainEvent<TripFact> {}
/** A stage was added to a trip. */
export class StageAddedEvent extends DomainEvent<TripFact & { stageId: string; checkIn: string; checkOut: string }> {}
/** A stage's place or dates changed. */
export class StageChangedEvent extends DomainEvent<TripFact & { stageId: string; checkIn: string; checkOut: string }> {}
/**
 * A stage was moved, and with it what the member asked to follow (ADR 228): the stages and visits moved, from and to, and the trip's
 * days when they widened. One fact for the whole move, recorded in the transaction that saves it.
 */
export class StageRescheduledEvent extends DomainEvent<
  TripFact & {
    stageId: string;
    stages: { stageId: string; checkIn: string; checkOut: string }[];
    visits: { visitId: string; day: string }[];
    from: string;
    to: string;
  }
> {}
/** A stage was removed; the visits on its days stay. */
export class StageRemovedEvent extends DomainEvent<TripFact & { stageId: string }> {}
/** A booking was attached to a stage, by a member or because it was made for its dates. */
export class BookingAttachedEvent extends DomainEvent<TripFact & { stageId: string; bookingId: string }> {}
/** A booking was detached from its stage. */
export class BookingDetachedEvent extends DomainEvent<TripFact & { stageId: string; bookingId: string }> {}
/** The booking of a stage was cancelled: the stage stays, marked so, with its visits. */
export class StageBookingCancelledEvent extends DomainEvent<{
  tripId: string;
  stageId: string;
  bookingId: string;
  at: string;
}> {}
/** The booking of a stage moved to other dates, and the stage followed it. */
export class StageDatesFollowedEvent extends DomainEvent<{
  tripId: string;
  stageId: string;
  bookingId: string;
  checkIn: string;
  checkOut: string;
  at: string;
}> {}
/** Visits were added to a trip, in one go. */
export class VisitsAddedEvent extends DomainEvent<TripFact & { visitIds: string[] }> {}
/** A visit changed. */
export class VisitChangedEvent extends DomainEvent<TripFact & { visitId: string }> {}
/** A member marked a visit done, or not done again: the step of the day is validated or no more, for every member to see. */
export class VisitMarkedDoneEvent extends DomainEvent<TripFact & { visitId: string; done: boolean }> {}
/** A visit was removed. */
export class VisitRemovedEvent extends DomainEvent<TripFact & { visitId: string }> {}
/** Visits were proposed to a trip's members, in one go, by a member or an assistant for them (ADR 189). */
export class VisitsSuggestedEvent extends DomainEvent<
  TripFact & { suggestionIds: string[]; assistant: string | null }
> {}
/** A member kept a visit proposed: it became the visit named. */
export class SuggestionKeptEvent extends DomainEvent<TripFact & { suggestionId: string; visitId: string }> {}
/** A member passed a visit proposed: it is gone. */
export class SuggestionPassedEvent extends DomainEvent<TripFact & { suggestionId: string }> {}
/** A member passed a proposal of a stage (an event or a place to visit): it is not proposed to them again there. */
export class ProposalPassedEvent extends DomainEvent<TripFact & { stageId: string; proposalId: string }> {}
/** An account joined a trip by its invitation. */
export class MemberJoinedEvent extends DomainEvent<{ tripId: string; accountId: string; at: string }> {}
/** A member left a trip. */
export class MemberLeftEvent extends DomainEvent<{ tripId: string; accountId: string; at: string }> {}
/** The owner removed a member from a trip. */
export class TripMemberRemovedEvent extends DomainEvent<TripFact & { accountId: string }> {}
/** The owner renewed a trip's invitation: the old link answers no more. */
export class InvitationRenewedEvent extends DomainEvent<TripFact> {}

/**
 * A member invited a companion by email (ADR 237): the invitation's id, the address, and the trip's name and invitation as they
 * were then, for Trips to announce. The trip keeps when it was sent, not the address.
 */
export class CompanionInvitedEvent extends DomainEvent<
  TripFact & { id: string; email: string; tripName: string; invitation: string }
> {}
/** A member said where they set out from and where they go after the trip, each their own, as they are now. */
export class JourneyEndsSetEvent extends DomainEvent<
  TripFact & { startPlace: string | null; endPlace: string | null }
> {}
/** A member set, changed or removed their own reminder before a visit: the minutes before its time, or null for none. */
export class VisitReminderSetEvent extends DomainEvent<TripFact & { visitId: string; minutes: number | null }> {}
/** A member renewed their own calendar link of a trip: the old one answers no more. */
export class TripCalendarLinkRenewedEvent extends DomainEvent<TripFact> {}
/** A member detached a visit from the trip (ADR 193): it went back to their own agenda, with the same id. */
export class VisitDetachedEvent extends DomainEvent<TripFact & { visitId: string }> {}

/**
 * A member's reminder before a visit fell due (the storm visit-reminder-push): the time they asked to be warned before its hour has
 * come, and it is told on their devices. `id` is this telling's, once; `day` and `time` the visit's, on its place's clocks.
 */
export class VisitReminderDueEvent extends DomainEvent<{
  id: string;
  tripId: string;
  accountId: string;
  visitId: string;
  title: string;
  place: string | null;
  day: string;
  time: string;
  minutes: number;
  at: string;
}> {}

/** A member reviewed the trip, or said their review again, which replaced it (the storm trip-review): their stars and whether they commented. */
export class TripReviewedEvent extends DomainEvent<TripFact & { rating: number; commented: boolean }> {}
/** A member shared the trip by a public link (the storm trip-review): whoever holds its key reads it, without signing in. */
export class TripSharedEvent extends DomainEvent<TripFact> {}
/** A member stopped sharing the trip (the storm trip-review): its public link answers no more. */
export class TripUnsharedEvent extends DomainEvent<TripFact> {}
