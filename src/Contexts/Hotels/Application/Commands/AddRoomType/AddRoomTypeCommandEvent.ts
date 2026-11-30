import { CommandEvent } from '@Architecture/Domain';

/** Asks for a room type to be added to an establishment, with no unit yet. Its answer is the new type's id. */
export class AddRoomTypeCommandEvent extends CommandEvent<{
  establishmentId: string;
  name: string;
  description: string;
  capacity: number;
  nightlyPrice: number;
}> {}
