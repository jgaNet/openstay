import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing's verification request to be refused: an administrator read the documents and says why (feature 106). * `approvalId` is the administrator's approval of this very decision (ADR 100, ADR 117), which a channel that requires one sends
 * and the handler uses once.
 */
export class RefuseListingVerificationCommandEvent extends CommandEvent<{
  listingId: string;
  reason: string;
  approvalId?: string;
}> {}
