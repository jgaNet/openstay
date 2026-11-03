import { DomainEvent } from '@Architecture/Domain';

/** A host set a nightly price for a range of nights: those nights take it, replacing the price they had. */
export class SeasonalPriceSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the nightly prices of the nights given: each takes its price, replacing the price it had. */
export class NightlyPricesSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host cleared a range of nights: they go back to the listing's nightly price. */
export class SeasonalPricesClearedEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the weekly and the monthly discounts of a listing: the ones a stay priced from now on takes. */
export class DiscountsSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the extra guest fee of a listing: the guests it includes, and the fee for each guest above them. */
export class ExtraGuestFeeSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the last-minute discount of a listing: the stays that start within its days take it from now on. */
export class LastMinuteDiscountSetEvent extends DomainEvent<{ listingId: string }> {}
