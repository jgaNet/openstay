import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to include `fromGuests` guests in its price, and to charge `perGuestPerNight` cents for each guest above them, each night. */
export class SetExtraGuestFeeCommandEvent extends CommandEvent<{
  listingId: string;
  fromGuests: number;
  perGuestPerNight: number;
}> {}
