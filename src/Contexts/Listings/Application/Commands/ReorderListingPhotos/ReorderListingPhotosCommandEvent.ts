import { CommandEvent } from '@Architecture/Domain';

/** The host side puts the photos of a listing in a new order: every photo's id, the first the cover (feature listing-photos). */
export class ReorderListingPhotosCommandEvent extends CommandEvent<{ listingId: string; photoIds: string[] }> {}
