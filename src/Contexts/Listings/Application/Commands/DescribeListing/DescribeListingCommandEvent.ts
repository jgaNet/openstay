import { CommandEvent } from '@Architecture/Domain';

import { ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';

export interface DescribeListingPayload extends ListingFields {
  listingId: string;
}

/** A signed-in host replaces the description of one of their listings. */
export class DescribeListingCommandEvent extends CommandEvent<DescribeListingPayload> {}
