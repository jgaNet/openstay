import { DomainEvent } from '@Architecture/Domain';

type JourneyFact = { journeyId: string; by: string; at: string };

/** An account started a journey to book a place, at its first revision. */
export class JourneyStartedEvent extends DomainEvent<JourneyFact & { kind: string; revision: number }> {}
/** The constraints of a journey changed, and its revision rose to the one named. */
export class JourneyConstraintsChangedEvent extends DomainEvent<JourneyFact & { revision: number }> {}
/** Its owner gave a journey up; nothing it led to is cancelled. */
export class JourneyAbandonedEvent extends DomainEvent<JourneyFact> {}
/** Its owner chose a listing for a journey: the place they want to book, by Listings' id. */
export class JourneyListingChosenEvent extends DomainEvent<JourneyFact & { listingId: string }> {}
/** Its owner noted on a journey the quote Booking gave them, at the revision named. */
export class JourneyQuoteNotedEvent extends DomainEvent<JourneyFact & { quoteId: string; revision: number }> {}
