import { CommandEvent } from '@Architecture/Domain';

import { ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';

/** A signed-in host drafts a place with its description. */
export class DraftListingCommandEvent extends CommandEvent<ListingFields> {}
