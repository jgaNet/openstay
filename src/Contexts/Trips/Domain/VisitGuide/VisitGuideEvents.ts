import { DomainEvent } from '@Architecture/Domain';

type GuideFact = { guideId: string; tripId: string; visitId: string; by: string; at: string };

/** A visit's guide was written, its first version (ADR 238). */
export class VisitGuideSavedEvent extends DomainEvent<GuideFact & { steps: number; sources: number }> {}
/** A visit's guide was written again: a new version, its steps that stayed keeping their ids. */
export class VisitGuideRevisedEvent extends DomainEvent<
  GuideFact & { version: number; steps: number; sources: number }
> {}
/** A visit's guide was removed, by a member or with its visit; the files of its steps' sounds, to remove from the store (ADR 240). */
export class VisitGuideRemovedEvent extends DomainEvent<GuideFact & { soundFiles: string[] }> {}
/** A step of a visit's guide was told by the server's voice (ADR 240): its sound is kept, and the players play it. */
export class VisitGuideStepVoicedEvent extends DomainEvent<{
  guideId: string;
  tripId: string;
  visitId: string;
  stepId: string;
  seconds: number;
  at: string;
}> {}
