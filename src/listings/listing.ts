import type { Amenity } from './amenities';
import type { ArrivalDays } from './arrival-days';
import type { BookingWindow } from './booking-window';
import type { Discounts } from './discounts';
import type { ExtraGuests } from './extra-guests';
import type { HouseRules } from './house-rules';
import type { LastMinute } from './last-minute';
import type { Location } from './location';

export const CANCELLATION_POLICIES = ['flexible', 'moderate', 'strict'] as const;
export type CancellationPolicy = (typeof CANCELLATION_POLICIES)[number];

export const LISTING_STATUSES = ['draft', 'published', 'suspended', 'archived'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/** `instant`: a stay is confirmed at once. `request`: a stay is requested, and its host accepts or declines it. */
export const BOOKING_MODES = ['instant', 'request'] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

/** What a host says about a place: every field a host sets, and what `PUT` replaces. Money is in cents. */
export interface ListingDescription {
  readonly title: string;
  readonly city: string;
  readonly capacity: number;
  readonly nightlyPrice: number;
  readonly cleaningFee: number;
  readonly cancellationPolicy: CancellationPolicy;
}

export interface Listing extends ListingDescription {
  readonly id: string;
  readonly hostId: string;
  readonly status: ListingStatus;
  /** The shortest and the longest stay, in nights. The host sets them; until then they are 1 and 365. */
  readonly minNights: number;
  readonly maxNights: number;
  /** The city's tourist tax per guest and per night, in cents. 0 until the host declares one. */
  readonly touristTax: number;
  /** How a stay is booked. `instant` until the host says otherwise. */
  readonly bookingMode: BookingMode;
  /** The amenities the host declares, in the order of `AMENITIES`. None until declared. */
  readonly amenities: readonly Amenity[];
  /** The house rules the host declares. The defaults until declared. */
  readonly houseRules: HouseRules;
  /** The long-stay discounts the host declares. 0 for both until declared. */
  readonly discounts: Discounts;
  /** The guests the price includes, and the fee per guest above them and per night. `null` until the host sets them. */
  readonly extraGuests: ExtraGuests | null;
  /** The last-minute discount for stays that start soon. `null` until the host sets it. */
  readonly lastMinute: LastMinute | null;
  /** How soon and how far ahead a stay may start. Notice 0 and 365 days ahead until the host sets them. */
  readonly bookingWindow: BookingWindow;
  /** The days a stay may start on and end on. Every day of the week until the host sets them. */
  readonly arrivalDays: ArrivalDays;
  /** Where the listing is, placed by its host. `null` until placed: such a listing is never found by an area. */
  readonly location: Location | null;
  /** The organisation the listing was moved into, `null` while it is none. A listing belongs to one at most. */
  readonly organisationId: string | null;
}
