import { CommandEvent } from '@Architecture/Domain';

/** Asks for the connection's mapping to be these: each room type, the channel manager's room type, and the one rate followed. */
export class MapRoomTypesCommandEvent extends CommandEvent<{
  connectionId: string;
  mappings: { roomTypeId: string; channelRoomTypeId: string; channelRateId: string }[];
}> {}
