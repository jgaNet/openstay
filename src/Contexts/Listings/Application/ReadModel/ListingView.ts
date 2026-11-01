import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';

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
}
