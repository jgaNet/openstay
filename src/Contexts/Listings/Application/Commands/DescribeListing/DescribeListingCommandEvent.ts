import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to say something else about its place. Every field is replaced. */
export class DescribeListingCommandEvent extends CommandEvent<{
  listingId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
}> {}
