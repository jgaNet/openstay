import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing to be drafted by the signed-in host. Its answer is the new listing's id. */
export class DraftListingCommandEvent extends CommandEvent<{
  title: string;
  city: string;
  capacity: number;
  /** Left out or null for a listing hosted for free: it asks no price (the free-hosting storm). */
  nightlyPrice?: number | null;
  cleaningFee: number;
  cancellationPolicy: string;
  /** The country, as its ISO 3166-1 alpha-2 code; left out, the listing is in France. */
  country?: string;
  /** The currency every amount of the listing is in, ISO 4217; left out, the euro (ADR 86). */
  currency?: string;
  /** The language the title and the description are written in, a tag (`fr`, `en-GB`); left out, the language the host reads in. */
  defaultLanguage?: string;
  /** The description, in that language; left out, none yet. */
  description?: string;
  /** The bedrooms, beds and bathrooms, each a whole number; one left out is not counted yet. */
  bedrooms?: number;
  beds?: number;
  bathrooms?: number;
}> {}
