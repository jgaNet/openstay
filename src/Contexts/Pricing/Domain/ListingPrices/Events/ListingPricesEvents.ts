import { DomainEvent } from '@Architecture/Domain';

/** A host (or a manager of its organisation) set the fee per guest above the ones the price includes. */
export interface ExtraGuestFeeSetPayload {
  listingId: string;
  fromGuests: number;
  perGuestPerNight: number;
}

export class ExtraGuestFeeSetEvent extends DomainEvent<ExtraGuestFeeSetPayload> {}

/** A host (or a manager of its organisation) set the last-minute discount: a percentage for the stays that start within some days. */
export interface LastMinuteDiscountSetPayload {
  listingId: string;
  withinDays: number;
  percent: number;
}

export class LastMinuteDiscountSetEvent extends DomainEvent<LastMinuteDiscountSetPayload> {}
