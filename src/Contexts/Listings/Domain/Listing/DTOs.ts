import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { SeasonFields } from '@Contexts/Listings/Domain/Listing/Season';
import { DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';

/** The fields a host describes a listing with, as the request sent them: whether each is allowed is the value object's to say. */
export interface DescriptionFields {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
}

/** What a listing is when it is stored: its fields as plain values, and the version it was read at. */
export interface ListingSnapshot extends DescriptionFields {
  id: string;
  hostId: string;
  status: ListingStatus;
  createdAt: string;
  /** The organisation the listing belongs to, or null while its host keeps it alone. */
  organisationId: string | null;
  firstPublishedAt: string | null;
  minNights: number;
  maxNights: number;
  touristTax: number;
  bookingMode: string;
  amenities: string[];
  houseRules: HouseRulesFields;
  /** The seasonal prices of the listing, in date order: non-overlapping ranges of nights, each with its own price. */
  seasons: SeasonFields[];
  /** The discounts for a weekly and for a monthly stay, each a whole percentage from 0 to 50. */
  discounts: DiscountsFields;
  /** How soon a stay may start (the notice) and how far ahead (the advance), in days. */
  bookingWindow: BookingWindowFields;
  /** The weekdays a stay may start on (check-in) and may end on (check-out): each a list of monday … sunday. */
  arrivalDays: ArrivalDaysFields;
  /** The listing's place on the map, both coordinates or neither (null until its host places it). */
  latitude: number | null;
  longitude: number | null;
  version: number;
}
