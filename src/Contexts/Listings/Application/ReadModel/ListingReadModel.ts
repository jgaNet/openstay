import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** A listing as its host and its travellers read it: the description, its host, its tourist tax and its state. */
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
  status: ListingStatus;
}
