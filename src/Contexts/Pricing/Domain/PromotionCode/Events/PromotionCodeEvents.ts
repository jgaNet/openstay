import { DomainEvent } from '@Architecture/Domain';

/** A host, or a manager of the listing's organisation, created a promotion code: the fact, with its terms. */
export class PromotionCodeCreatedEvent extends DomainEvent<{
  codeId: string;
  listingId: string;
  code: string;
  percent: number;
  uses: number;
}> {}

/** A stay booked from a quote with a code took one of its uses; `usesLeft` is what remains after it. */
export class PromotionCodeUsedEvent extends DomainEvent<{
  codeId: string;
  listingId: string;
  code: string;
  usesLeft: number;
}> {}
