import { CommandEvent } from '@Architecture/Domain';

export interface SetStayLimitsPayload {
  listingId: string;
  minNights: number;
  maxNights: number;
}

/** A signed-in host sets the shortest and the longest stay of one of their listings. */
export class SetStayLimitsCommandEvent extends CommandEvent<SetStayLimitsPayload> {}
