import { CommandEvent } from '@Architecture/Domain';

export type ListingDescriptionPayload = {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
};

/** A host describes a new place. */
export class DraftListingCommandEvent extends CommandEvent<ListingDescriptionPayload> {}
