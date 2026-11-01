/** A listing a search found, as a traveller reads it: its terms and its state. */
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
