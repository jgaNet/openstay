import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';

/** A listing as a screen reads it: its description, its host, its stay limits and its state. */
export interface ListingView {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: ListingStatus;
  minNights: number;
  maxNights: number;
  touristTax: number;
  bookingMode: string;
  /** The amenities in the order of the list the product offers. */
  amenities: string[];
  houseRules: HouseRulesFields;
  /** Where the listing is on the map, or null until its host places it. */
  location: { latitude: number; longitude: number } | null;
  /** The discounts for a weekly and for a monthly stay, each a whole percentage from 0 to 50. */
  discounts: DiscountsFields;
  /** How soon a stay may start (the notice) and how far ahead (the advance), in days. */
  bookingWindow: BookingWindowFields;
  arrivalDays: ArrivalDaysFields;
  /** The organisation the listing belongs to, or null while its host keeps it alone. */
  organisationId: string | null;
  /** The extra-guest fee Pricing set for it (docs/adr/0043-the-extra-guest-fee.md): the guests it includes and the fee per guest per night, or null until set. */
  extraGuests: { fromGuests: number; perGuestPerNight: number } | null;
  /** The last-minute discount Pricing set for it (docs/adr/0044-the-last-minute-discount.md): the days it reaches and the percentage, or null until set. */
  lastMinute: { withinDays: number; percent: number } | null;
}
