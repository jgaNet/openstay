import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing an upheld report suspended to be published again, with the note of the administrator who reinstates it. * `approvalId` is the administrator's approval of this very decision (ADR 100, ADR 117), which a channel that requires one sends
 * and the handler uses once.
 */
export class ReinstateListingCommandEvent extends CommandEvent<{
  listingId: string;
  note: string;
  approvalId?: string;
}> {}
