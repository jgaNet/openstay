import { CommandEvent } from '@Architecture/Domain';

/** Asks for the nightly price of a room type to be set: the price of a night of each of its units. */
export class SetRoomTypePriceCommandEvent extends CommandEvent<{
  establishmentId: string;
  roomTypeId: string;
  nightlyPrice: number;
}> {}
