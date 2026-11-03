import { DomainEvent } from '@Architecture/Domain';

/** A host (or a manager of its organisation) set the fee per guest above the ones the price includes. */
export interface ExtraGuestFeeSetPayload {
  listingId: string;
  fromGuests: number;
  perGuestPerNight: number;
}

export class ExtraGuestFeeSetEvent extends DomainEvent<ExtraGuestFeeSetPayload> {}
