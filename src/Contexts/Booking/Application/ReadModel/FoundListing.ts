/** A listing a search found, as a traveller reads it. Its nights are not checked yet: no calendar blocks any. */
export interface FoundListing {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
}
