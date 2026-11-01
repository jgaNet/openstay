import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';

/** A listing as its host and its travellers read it: the description, its host, its tourist tax, its amenities, its house rules, its state and how it is booked. */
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
}
