import { DomainEvent } from '@Architecture/Domain';

/** A host (or a manager of its organisation) created a promotion code on a listing. */
export interface PromotionCodeCreatedPayload {
  codeId: string;
  listingId: string;
  code: string;
  percent: number;
  uses: number;
}

export class PromotionCodeCreatedEvent extends DomainEvent<PromotionCodeCreatedPayload> {}

/** A booking made from a quote with the code took one of its uses; `usesLeft` is what remains after it. */
export interface PromotionCodeUsedPayload {
  codeId: string;
  listingId: string;
  code: string;
  usesLeft: number;
}

export class PromotionCodeUsedEvent extends DomainEvent<PromotionCodeUsedPayload> {}
