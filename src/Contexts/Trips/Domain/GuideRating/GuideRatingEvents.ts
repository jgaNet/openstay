import { DomainEvent } from '@Architecture/Domain';

/** A traveller rated a shared guide they took, or changed their rating (ADR 242). */
export class SharedGuideRatedEvent extends DomainEvent<{
  ratingId: string;
  guideId: string;
  accountId: string;
  stars: number;
  at: string;
}> {}
