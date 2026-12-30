import { DomainEvent } from '@Architecture/Domain';

type GuideFact = { guideId: string; tripId: string; visitId: string; by: string; at: string };

/** A visit's guide was written, its first version (ADR 238). */
export class VisitGuideSavedEvent extends DomainEvent<GuideFact & { steps: number; sources: number }> {}
/** A visit's guide was written again: a new version, its steps that stayed keeping their ids. */
export class VisitGuideRevisedEvent extends DomainEvent<
  GuideFact & { version: number; steps: number; sources: number }
> {}
/** A visit's guide was removed, by a member or with its visit. */
export class VisitGuideRemovedEvent extends DomainEvent<GuideFact> {}
