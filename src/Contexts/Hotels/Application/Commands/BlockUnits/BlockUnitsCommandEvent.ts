import { CommandEvent } from '@Architecture/Domain';

/** Asks for `count` units of a room type, free on every night, to be blocked from `from` up to the night before `to`. */
export class BlockUnitsCommandEvent extends CommandEvent<{
  establishmentId: string;
  roomTypeId: string;
  count: number;
  from: string;
  to: string;
}> {}
