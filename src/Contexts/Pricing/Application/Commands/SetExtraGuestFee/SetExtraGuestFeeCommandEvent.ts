import { CommandEvent } from '@Architecture/Domain';

export interface SetExtraGuestFeePayload {
  listingId: string;
  fromGuests: number;
  perGuestPerNight: number;
}

/** A signed-in host sets how many guests a listing's price includes and the fee per guest above, per night, in cents. */
export class SetExtraGuestFeeCommandEvent extends CommandEvent<SetExtraGuestFeePayload> {}
