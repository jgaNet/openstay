import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** What Pricing tells other contexts when a host sets a listing's extra-guest fee, in its public words. */
export interface ExtraGuestFeeSetPayload {
  listingId: string;
  fromGuests: number;
  perGuestPerNight: number;
}

/** Published by Pricing when a host, or a manager of the listing's organisation, sets the extra-guest fee of a listing. */
export class ExtraGuestFeeSetIntegrationEvent extends IntegrationEvent<ExtraGuestFeeSetPayload> {}

/** What Pricing tells other contexts when a host sets a listing's last-minute discount, in its public words. */
export interface LastMinuteDiscountSetPayload {
  listingId: string;
  withinDays: number;
  percent: number;
}

/** Published by Pricing when a host, or a manager of the listing's organisation, sets the last-minute discount of a listing. */
export class LastMinuteDiscountSetIntegrationEvent extends IntegrationEvent<LastMinuteDiscountSetPayload> {}

/** What Pricing tells other contexts when a host sets the nightly price of many nights, in its public words: each night and its price. */
export interface NightlyPricesSetPayload {
  listingId: string;
  prices: { date: string; nightlyPrice: number }[];
}

/** Published by Pricing when a host, or a manager of the listing's organisation, sets the nightly price of many nights of a listing. */
export class NightlyPricesSetIntegrationEvent extends IntegrationEvent<NightlyPricesSetPayload> {}
