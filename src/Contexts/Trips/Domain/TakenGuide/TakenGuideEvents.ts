import { DomainEvent } from '@Architecture/Domain';

type TakenFact = { takenId: string; tripId: string; visitId: string; guideId: string; by: string; at: string };

/** A member of a trip took, for one of its visits, a guide another trip shared of the same card (ADR 242). */
export class SharedGuideTakenEvent extends DomainEvent<TakenFact> {}
/** A visit left the shared guide it followed: it has no guide, until it takes another or is written one (ADR 242). */
export class SharedGuideLeftEvent extends DomainEvent<TakenFact> {}
