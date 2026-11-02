import { DomainEvent } from '@Architecture/Domain';

/** A host, or a manager of the listing's organisation, set the last-minute discount of a listing: the fact, with its terms. */
export class LastMinuteDiscountSetEvent extends DomainEvent<{
  listingId: string;
  withinDays: number;
  percent: number;
}> {}
