import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be `listed` in the search or `unlisted`. A value it does not hold is refused by the domain. */
export class SetListingVisibilityCommandEvent extends CommandEvent<{ listingId: string; visibility: string }> {}
