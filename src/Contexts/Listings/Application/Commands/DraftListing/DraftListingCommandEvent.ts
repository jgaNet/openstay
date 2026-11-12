import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing to be drafted by the signed-in host. Its answer is the new listing's id. */
export class DraftListingCommandEvent extends CommandEvent<{
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  /** The country, as its ISO 3166-1 alpha-2 code; left out, the listing is in France. */
  country?: string;
}> {}
