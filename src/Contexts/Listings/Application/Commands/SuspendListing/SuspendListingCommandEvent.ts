import { CommandEvent } from '@Architecture/Domain';

/** A host suspends a published listing: nobody books it until it is published again. */
export class SuspendListingCommandEvent extends CommandEvent<{ id: string }> {}
