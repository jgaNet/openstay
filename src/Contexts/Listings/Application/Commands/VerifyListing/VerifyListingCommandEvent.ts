import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing to be verified: an administrator checked it is where it says it is, and says what was checked. * `approvalId` is the administrator's approval of this very decision (ADR 100, ADR 117), which a channel that requires one sends
 * and the handler uses once.
 */
export class VerifyListingCommandEvent extends CommandEvent<{ listingId: string; note: string; approvalId?: string }> {}
