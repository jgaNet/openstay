import { CommandEvent } from '@Architecture/Domain';

/** A host declares the house rules of one of its listings: pets, smoking, events and the arrival and departure times. */
export class DeclareHouseRulesCommandEvent extends CommandEvent<{
  id: string;
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}> {}
