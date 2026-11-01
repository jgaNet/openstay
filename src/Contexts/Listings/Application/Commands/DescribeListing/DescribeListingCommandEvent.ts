import { CommandEvent } from '@Architecture/Domain';

import { ListingDescriptionPayload } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';

/** The host replaces a listing's whole description. */
export class DescribeListingCommandEvent extends CommandEvent<{ listingId: string } & ListingDescriptionPayload> {}
