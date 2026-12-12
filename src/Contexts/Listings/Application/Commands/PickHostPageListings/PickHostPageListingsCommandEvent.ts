import { CommandEvent } from '@Architecture/Domain';

/** Asks for a page to show these listings, in this order (the direct-channel storm). */
export class PickHostPageListingsCommandEvent extends CommandEvent<{ pageId: string; listingIds: string[] }> {}
