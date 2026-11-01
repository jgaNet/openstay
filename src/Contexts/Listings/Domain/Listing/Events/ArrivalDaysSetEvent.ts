import { DomainEvent } from '@Architecture/Domain';

/** A host set on which weekdays a stay at a listing may start and end: a quote given from now on reads them. */
export class ArrivalDaysSetEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  checkInDays: string[];
  checkOutDays: string[];
}> {}
