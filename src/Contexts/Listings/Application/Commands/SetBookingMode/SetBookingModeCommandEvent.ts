import { CommandEvent } from '@Architecture/Domain';

export interface SetBookingModePayload {
  listingId: string;
  /** The mode as the host sent it: `instant` or `request`. The domain says which values are allowed. */
  mode: string;
}

/** A signed-in host sets how the bookings of one of their listings are confirmed (ADR 8). */
export class SetBookingModeCommandEvent extends CommandEvent<SetBookingModePayload> {}
