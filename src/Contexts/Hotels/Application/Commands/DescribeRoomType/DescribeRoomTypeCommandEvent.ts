import { CommandEvent } from '@Architecture/Domain';

/** Asks for what a room type says of itself to be said again: its name, description and capacity. */
export class DescribeRoomTypeCommandEvent extends CommandEvent<{
  establishmentId: string;
  roomTypeId: string;
  name: string;
  description: string;
  capacity: number;
}> {}
