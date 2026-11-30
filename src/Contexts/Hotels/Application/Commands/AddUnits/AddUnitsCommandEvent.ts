import { CommandEvent } from '@Architecture/Domain';

/** Asks for `count` units to be added to a room type in one batch, each an ordinary listing. Its answer is the new units' ids. */
export class AddUnitsCommandEvent extends CommandEvent<{
  establishmentId: string;
  roomTypeId: string;
  count: number;
}> {}
