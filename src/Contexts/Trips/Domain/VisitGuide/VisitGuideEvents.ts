import { DomainEvent } from '@Architecture/Domain';

/** A guide's fact: its trip, or null while it guides an entry of an agenda (ADR 243). */
type GuideFact = { guideId: string; tripId: string | null; visitId: string; by: string; at: string };

/** A visit's guide was written, its first version (ADR 238). */
export class VisitGuideSavedEvent extends DomainEvent<GuideFact & { steps: number; sources: number }> {}
/** A visit's guide was written again: a new version, its steps that stayed keeping their ids. */
export class VisitGuideRevisedEvent extends DomainEvent<
  GuideFact & { version: number; steps: number; sources: number }
> {}
/** A visit's guide was removed, by a member or with its visit; the files of its steps' sounds, to remove from the store (ADR 240). */
export class VisitGuideRemovedEvent extends DomainEvent<GuideFact & { soundFiles: string[] }> {}

/** Its author shared the guide with the travellers who keep the same card (ADR 242). */
export class VisitGuideSharedEvent extends DomainEvent<GuideFact & { sourceId: string }> {}

/** Its author stopped sharing the guide: those who took it keep it, no one else is offered it (ADR 242). */
export class VisitGuideUnsharedEvent extends DomainEvent<GuideFact> {}
/**
 * Every step of a visit's guide was said (the guide-voice-ready storm): the voice owes it nothing more and at least one step has its
 * sound. `id` is this telling's, born here, once; `accountId` is the member who wrote or revised it, to tell; `steps` how many of its
 * steps the voice tells.
 */
export class VisitGuideVoicedEvent extends DomainEvent<{
  id: string;
  guideId: string;
  tripId: string | null;
  visitId: string;
  accountId: string;
  title: string;
  steps: number;
  at: string;
}> {}
/** A step of a visit's guide was told by the server's voice (ADR 240): its sound is kept, and the players play it. */
export class VisitGuideStepVoicedEvent extends DomainEvent<{
  guideId: string;
  tripId: string | null;
  visitId: string;
  stepId: string;
  seconds: number;
  at: string;
}> {}

/**
 * A guide followed its entry (ADR 243): into the trip it was attached to (`tripId`), or back to its owner's agenda (`ownerId`).
 */
export class VisitGuideMovedEvent extends DomainEvent<{
  guideId: string;
  visitId: string;
  tripId: string | null;
  ownerId: string | null;
  at: string;
}> {}
