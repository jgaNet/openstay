import { CommandEvent } from '@Architecture/Domain';
import { DescriptionFields } from '@Contexts/Listings/Domain/Listing/DTOs';
/** A host replaces the description of one of its listings, until it is archived. */
export class DescribeListingCommandEvent extends CommandEvent<DescriptionFields & { id: string }> {}
