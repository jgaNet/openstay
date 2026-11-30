import { CommandEvent } from '@Architecture/Domain';

/** Asks for a unit to be detached from its room type: its listing is a listing on its own again. */
export class DetachUnitCommandEvent extends CommandEvent<{
  establishmentId: string;
  roomTypeId: string;
  unitId: string;
}> {}
