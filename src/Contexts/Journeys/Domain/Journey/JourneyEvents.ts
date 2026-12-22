import { DomainEvent } from '@Architecture/Domain';

type JourneyFact = { journeyId: string; by: string; at: string };

/** An account started a journey to book a place, at its first revision. */
export class JourneyStartedEvent extends DomainEvent<JourneyFact & { kind: string; revision: number }> {}
/** The constraints of a journey changed, and its revision rose to the one named. */
export class JourneyConstraintsChangedEvent extends DomainEvent<JourneyFact & { revision: number }> {}
/** Its owner gave a journey up; nothing it led to is cancelled. */
export class JourneyAbandonedEvent extends DomainEvent<JourneyFact> {}
