import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to have these house rules: pets, smoking and events, and the times of arrival and departure. */
export class DeclareHouseRulesCommandEvent extends CommandEvent<{
  listingId: string;
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}> {}
