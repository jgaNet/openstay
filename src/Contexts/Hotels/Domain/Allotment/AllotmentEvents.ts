import { DomainEvent } from '@Architecture/Domain';

/** Rooms of a type were allotted to a stay: one unit per room, each free on every night when they were named. Nothing is held. */
export class RoomsAllottedEvent extends DomainEvent<{
  allotmentId: string;
  roomTypeId: string;
  accountId: string;
  unitIds: string[];
  from: string;
  to: string;
  guests: number;
  at: string;
}> {}
