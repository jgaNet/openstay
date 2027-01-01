import { DomainEvent } from '@Architecture/Domain';

type ProgressFact = { progressId: string; tripId: string | null; visitId: string; accountId: string; at: string };

/** A traveller started a visit's guide, or went back to it at a step (ADR 239). */
export class VisitGuideStartedEvent extends DomainEvent<ProgressFact & { stepId: string }> {}
/** A traveller finished a step of a visit's guide. */
export class VisitGuideStepCompletedEvent extends DomainEvent<ProgressFact & { stepId: string }> {}
/** A traveller finished every step of a visit's guide. The visit is not marked done for it. */
export class VisitGuideCompletedEvent extends DomainEvent<ProgressFact> {}
/** A traveller set their progress in a visit's guide back to nothing. */
export class VisitGuideProgressResetEvent extends DomainEvent<ProgressFact> {}
