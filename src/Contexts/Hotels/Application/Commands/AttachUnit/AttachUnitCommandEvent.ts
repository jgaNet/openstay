import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing the organisation already has to become a unit of a room type. */
export class AttachUnitCommandEvent extends CommandEvent<{
  establishmentId: string;
  roomTypeId: string;
  listingId: string;
}> {}
