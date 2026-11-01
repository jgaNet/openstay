import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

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
}
