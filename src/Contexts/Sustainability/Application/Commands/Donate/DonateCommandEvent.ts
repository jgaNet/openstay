import { CommandEvent } from '@Architecture/Domain';

export interface DonatePayload {
  /** The amount in cents, at least 100. */
  amount: number;
  /** One of the donor's own bookings to give beside, or null. */
  bookingId: string | null;
  /** Whether the donation may be shown by name; false unless given. */
  public: boolean;
  /** The name shown for a public donation, 1 to 100 characters; null when it is not public. */
  name: string | null;
}

/** A signed-in account gives an amount, alone or beside one of its bookings (request 80). */
export class DonateCommandEvent extends CommandEvent<DonatePayload> {}
