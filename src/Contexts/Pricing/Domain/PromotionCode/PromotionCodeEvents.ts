import { DomainEvent } from '@Architecture/Domain';

/** A host created a promotion code on a listing: its name, its percentage and its number of uses. */
export class PromotionCodeCreatedEvent extends DomainEvent<{
  promotionCodeId: string;
  listingId: string;
  code: string;
}> {}

/** A booking made from a quote with the code took one of its uses. */
export class PromotionCodeUsedEvent extends DomainEvent<{ promotionCodeId: string; listingId: string; code: string }> {}
