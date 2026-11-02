import { CommandEvent } from '@Architecture/Domain';

/** A host, or a manager of its organisation, sets the extra-guest fee of a listing: the guests it includes and the fee per extra guest per night. */
export class SetExtraGuestFeeCommandEvent extends CommandEvent<{
  id: string;
  fromGuests: number;
  perGuestPerNight: number;
}> {}
