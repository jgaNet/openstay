import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** A listing as a screen reads it: what the host said about it, and where it is in its life. */
export interface ListingView {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
  status: ListingStatus;
  /** The shortest and the longest stay the listing takes, in nights. */
  minNights: number;
  maxNights: number;
}
