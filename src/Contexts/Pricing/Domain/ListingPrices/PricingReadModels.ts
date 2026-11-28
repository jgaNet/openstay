/** The price of one night of a listing: the season's price for it, or the listing's nightly price when no season prices it. */
export interface NightlyPrice {
  /** The night, YYYY-MM-DD. */
  date: string;
  /** The price of the night, in cents. */
  nightlyPrice: number;
}

/** One line of what a stay costs, as Pricing states it: the nights, a discount, the extra guests. Booking adds the rest. */
export interface PriceLine {
  label: string;
  for: 'host';
  /** In cents: a discount is negative. */
  amount: number;
}

/** The weekly and the monthly discounts as a screen reads them, each a whole percentage: 0 and 0 until the host sets them. */
export interface DiscountsView {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** The extra guest fee as a screen reads it, or `null` until the host sets one. */
export interface ExtraGuestFeeView {
  fromGuests: number;
  perGuestPerNight: number;
}

/** The last-minute discount as a screen reads it, or `null` until the host sets one. */
export interface LastMinuteView {
  withinDays: number;
  percent: number;
}

/** The pricing terms of a listing as a read model: what its discounts, its extra guest fee and its last-minute discount say today. */
export interface PricingTermsView {
  listingId: string;
  discounts: DiscountsView;
  extraGuests: ExtraGuestFeeView | null;
  lastMinute: LastMinuteView | null;
}
