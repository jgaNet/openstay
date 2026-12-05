import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be archived. */
/** `approvalId` is the person's approval of this very archiving (ADR 100), which a channel that requires one sends and the handler uses once. */
export class ArchiveListingCommandEvent extends CommandEvent<{ listingId: string; approvalId?: string }> {}
