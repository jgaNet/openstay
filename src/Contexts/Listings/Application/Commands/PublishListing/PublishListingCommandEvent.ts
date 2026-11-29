import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the host's listing to be published. `approvalId` is the person's approval of this very publication (ADR 100), which a
 * channel that requires one sends and the handler uses once.
 */
export class PublishListingCommandEvent extends CommandEvent<{ listingId: string; approvalId?: string }> {}
