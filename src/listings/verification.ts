import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { Listing, Listings } from './listings';

/**
 * Verifying a listing (request 70): an administrator checks that the listing is where it says it is, and the listing then reads as
 * verified, with the time. The verification and its entry of the audit log (request 67) are written in one transaction, so the entry
 * is kept with the verification, or not at all. A listing that is archived, or verified already, is refused (409) and nothing is written.
 * A verification is undone by a change of the listing's address (see `Listings.update` and `Listings.setLocation`), not here.
 */
export class Verification {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /** Verifies the listing of the id, with the administrator's `note` on what was checked, and answers it as it now reads. */
  async verify(id: string, administratorId: string, note: string): Promise<Listing> {
    return inTransaction(this.database, async () => {
      const listing = await this.listings.find(id);
      if (listing === undefined) {
        throw new Refusal(404, 'there is no such listing');
      }
      if (listing.status === 'archived') {
        throw new Refusal(409, 'an archived listing cannot be verified');
      }
      if (listing.verified) {
        throw new Refusal(409, 'the listing is verified already');
      }
      const at = clockIso();
      await this.database.prepare('UPDATE listings SET verified_at = ? WHERE id = ?').run(at, id);
      await recordDecision(this.database, {
        at,
        adminId: administratorId,
        action: 'listing-verified',
        subjectId: id,
        note,
      });
      return { ...listing, verified: true, verifiedAt: at };
    });
  }
}
