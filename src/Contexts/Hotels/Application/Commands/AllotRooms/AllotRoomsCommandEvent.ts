import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for `rooms` units of a room type to be named for a stay from `from` up to the night before `to`, for a party of `guests`. Its
 * answer is the allotment's id and the units named, one per room.
 */
export class AllotRoomsCommandEvent extends CommandEvent<{
  roomTypeId: string;
  rooms: number;
  from: string;
  to: string;
  guests: number;
}> {}
