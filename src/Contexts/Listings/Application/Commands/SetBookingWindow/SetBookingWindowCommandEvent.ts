import { CommandEvent } from '@Architecture/Domain';

export interface SetBookingWindowPayload {
  listingId: string;
  minNoticeDays: number;
  maxAdvanceDays: number;
}

/** A signed-in host sets how soon and how far ahead a stay of one of their listings may start, in days. */
export class SetBookingWindowCommandEvent extends CommandEvent<SetBookingWindowPayload> {}
