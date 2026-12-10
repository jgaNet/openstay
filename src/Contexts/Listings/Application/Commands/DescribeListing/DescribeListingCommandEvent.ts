import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to say something else about its place. Every field given is replaced; the optional ones left out are kept. */
export class DescribeListingCommandEvent extends CommandEvent<{
  listingId: string;
  title: string;
  city: string;
  capacity: number;
  /** Left out or null for a listing hosted for free: it asks no price (the free-hosting storm). */
  nightlyPrice?: number | null;
  cleaningFee: number;
  cancellationPolicy: string;
  /** The description in the listing's default language; left out, the one it has is kept. */
  description?: string;
  /** The bedrooms, beds and bathrooms, each a whole number; one left out keeps the count the listing has. */
  bedrooms?: number;
  beds?: number;
  bathrooms?: number;
}> {}
