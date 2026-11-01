import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { LocationFields } from '@Contexts/Listings/Domain/Listing/Location';
import { DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';

/** A listing as its host and its travellers read it: the description, its host, its tourist tax, its amenities, its house rules, its state, how it is booked and where it is on the map. */
export interface ListingReadModel {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
  minNights: number;
  maxNights: number;
  touristTax: number;
  amenities: string[];
  houseRules: HouseRulesFields;
  /** The weekly and the monthly discount, in whole percentages: both 0 until the host sets them (ADR 20). */
  discounts: DiscountsFields;
  /** How soon and how far ahead a stay may start, in days: 0 and 365 until the host sets them (ADR 21). */
  bookingWindow: BookingWindowFields;
  /** The days a stay may start on and end on, every day until the host sets them (ADR 22). */
  arrivalDays: ArrivalDaysFields;
  status: ListingStatus;
  bookingMode: BookingMode;
  /** Where the host placed the listing, or null until it does. */
  location: LocationFields | null;
  /** The organisation the listing is in, or null while it is in none (ADR 27). */
  organisationId: string | null;
}
