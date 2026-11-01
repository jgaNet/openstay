import { DomainEvent } from '@Architecture/Domain';

/** A host declared the house rules of a listing: pets, smoking, events and the arrival and departure times. */
export class HouseRulesDeclaredEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}> {}
