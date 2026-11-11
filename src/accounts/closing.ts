import { clockNow } from '../clock';
import type { Database } from '../database';
import { dateText } from '../dates';
import { expireRequests } from '../bookings/expiry';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';

/**
 * Closes accounts. An account closes itself, and is refused while it has a stay to come: a booking requested or confirmed,
 * as its traveller or as the host of its listing, whose check-out is after today.
 *
 * What goes: the account's email and password, so it signs in no more and its email is free for a new account; its two-factor
 * secret and recovery codes (request 77); its listings, which are archived; its holds, its favourites, and its memberships of
 * organisations, so nobody else sees it there.
 * What stays: its bookings, and with them their payments, refunds, payouts and receipts, which are the record of the money.
 * Where those name the account, they say nothing of it: its email is cleared, and a closed account is never a contact.
 */
export class AccountClosings {
  constructor(private readonly database: Database) {}

  /** Closes the account, or refuses (409) while it has a stay to come. A closed account, or an unknown one, is refused (401). */
  async close(accountId: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const now = clockNow();
      const row = (await this.database.prepare('SELECT closed_at FROM accounts WHERE id = ?').get(accountId)) as
        { closed_at: string | null } | undefined;
      if (!row || row.closed_at !== null) {
        throw new Refusal(401, 'sign in first');
      }
      // A request whose time has passed ends first: it is no stay to come. An overdue payment lapses only at the sweep.
      await expireRequests(this.database, now);
      const stayToCome = await this.database
        .prepare(
          `SELECT id FROM bookings
            WHERE status IN ('requested', 'confirmed') AND check_out > ? AND (traveller_id = ? OR host_id = ?)
            LIMIT 1`,
        )
        .get(dateText(now), accountId, accountId);
      if (stayToCome) {
        throw new Refusal(
          409,
          'the account has a stay to come, so it cannot be closed until that stay is over or cancelled',
        );
      }

      await this.database
        .prepare(
          `UPDATE listings SET status = 'archived' WHERE host_id = ? AND status IN ('draft', 'published', 'suspended')`,
        )
        .run(accountId);
      await this.database
        .prepare('DELETE FROM held_nights WHERE hold_id IN (SELECT id FROM holds WHERE traveller_id = ?)')
        .run(accountId);
      await this.database.prepare('DELETE FROM holds WHERE traveller_id = ?').run(accountId);
      await this.database.prepare('DELETE FROM favourites WHERE account_id = ?').run(accountId);
      await this.database.prepare('DELETE FROM organisation_members WHERE account_id = ?').run(accountId);
      await this.database.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
      await this.database.prepare('DELETE FROM two_factor_recovery_codes WHERE account_id = ?').run(accountId);
      // The email key becomes a placeholder: unique as the account id is, so the email is free for a new account.
      await this.database
        .prepare(
          `UPDATE accounts SET email = '', email_key = 'closed:' || id, password_hash = '', two_factor_secret = NULL,
                  closed_at = ? WHERE id = ?`,
        )
        .run(new Date(now).toISOString(), accountId);
    });
  }
}
