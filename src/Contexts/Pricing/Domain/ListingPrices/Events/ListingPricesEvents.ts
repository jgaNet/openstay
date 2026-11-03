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

/** A host (or a manager of its organisation) set the price of many nights at once, each a season of one night (feature 45). */
export interface NightlyPricesSetPayload {
  listingId: string;
  prices: { date: string; nightlyPrice: number }[];
}

export class NightlyPricesSetEvent extends DomainEvent<NightlyPricesSetPayload> {}
