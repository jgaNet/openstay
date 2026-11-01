import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { LocationFields } from '@Contexts/Listings/Domain/Listing/Location';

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
  status: ListingStatus;
  bookingMode: BookingMode;
  /** Where the host placed the listing, or null until it does. */
  location: LocationFields | null;
}
