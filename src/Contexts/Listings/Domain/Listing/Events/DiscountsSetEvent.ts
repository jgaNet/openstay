import { DomainEvent } from '@Architecture/Domain';

/** A host set the weekly and the monthly discount of a listing: a quote given from now on reads them. */
export class DiscountsSetEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  weeklyPercent: number;
  monthlyPercent: number;
}> {}
