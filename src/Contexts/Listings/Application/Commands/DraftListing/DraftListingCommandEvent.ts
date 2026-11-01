import { CommandEvent } from '@Architecture/Domain';
import { DescriptionFields } from '@Contexts/Listings/Domain/Listing/DTOs';
/** A host drafts a listing with its description: a draft, not yet found by travellers. */
export class DraftListingCommandEvent extends CommandEvent<DescriptionFields> {}
