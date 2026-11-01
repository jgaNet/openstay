import { CommandEvent } from '@Architecture/Domain';

export interface DeclareHouseRulesPayload {
  listingId: string;
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** A signed-in host declares the house rules of one of their listings: pets, smoking, events, and the arrival and departure times. */
export class DeclareHouseRulesCommandEvent extends CommandEvent<DeclareHouseRulesPayload> {}
