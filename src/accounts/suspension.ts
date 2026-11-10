import type { Database } from '../database';
import { recordDecision } from '../audit/audit';
import { dateText } from '../dates';
import { clockNow } from '../clock';
import { expireRequests, lapseUnpaid } from '../bookings/expiry';
import { recordStatus } from '../bookings/history';
import { Refusal } from '../errors';
import { Notice, Notices } from '../notices/notices';
import { inTransaction } from '../transactions';
import type { Role } from './accounts';

/** The longest reason or note of a suspension or a reinstatement. */
export const MAX_SUSPENSION_NOTE = 500;

export const ACCOUNT_STATUSES = ['active', 'suspended', 'closed'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** An account as an administrator reads it: `email` is `null` for a closed account. */
export interface AccountRead {
  id: string;
  email: string | null;
  roles: Role[];
  status: AccountStatus;
}

interface AccountRow {
  id: string;
  email: string;
  roles: string;
  closed_at: string | null;
  suspended_at: string | null;
}

/**
 * Suspending and reinstating accounts (request 66). Suspending an account, in one transaction: marks it suspended, ends every
 * token it was given (it signs in no more, and a token from before stays refused after a reinstatement), and cancels, as the
 * platform, each confirmed booking of its listings whose check-in is after today: the booking is cancelled with the whole total
 * refundable, its nights are free, its history says `cancelled` by nobody, and its traveller has a notice. The refunds that are
 * owed are asked of the provider by the background run, as for any cancellation. Because it is one transaction under the
 * database's write lock, each booking is cancelled once, with one notice, whichever server and however often it is asked.
 * Its listings keep their status; they are left out of search, quotes, holds and bookings while it is suspended (see
 * `Listings.onOffer`). Reinstating clears the mark and nothing else: nothing cancelled comes back.
 */
export class AccountSuspensions {
  constructor(
    private readonly database: Database,
    private readonly notices: Notices,
  ) {}

  /** The account as an administrator reads it, or a 404. */
  async get(id: string): Promise<AccountRead> {
    return toRead(await this.row(id));
  }

  /** Suspends the account. See the class. Refused (404) when unknown, (409) for the administrator's own account, a closed or a suspended account. */
  async suspend(accountId: string, administratorId: string, reason: string): Promise<AccountRead> {
    const notices: Notice[] = [];
    await inTransaction(this.database, async () => {
      const row = await this.row(accountId);
      if (row.id === administratorId) {
        throw new Refusal(409, 'an administrator cannot suspend their own account');
      }
      if (row.closed_at !== null) {
        throw new Refusal(409, 'a closed account cannot be suspended');
      }
      if (row.suspended_at !== null) {
        throw new Refusal(409, 'the account is already suspended');
      }
      const now = clockNow();
      const at = new Date(now).toISOString();
      await this.database.prepare('UPDATE accounts SET suspended_at = ? WHERE id = ?').run(at, accountId);
      await this.database.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
      await this.log(accountId, 'suspended', reason, administratorId, at);
      await recordDecision(this.database, {
        at,
        adminId: administratorId,
        action: 'account-suspended',
        subjectId: accountId,
        note: reason,
      });

      // What has ended by time ends first: an overdue payment lapses, a request past its time expires.
      await expireRequests(this.database, now);
      await lapseUnpaid(this.database, now);
      const stays = await this.database
        .prepare(
          `SELECT b.id, b.traveller_id, b.total FROM bookings b JOIN listings l ON l.id = b.listing_id
            WHERE l.host_id = ? AND b.status = 'confirmed' AND b.check_in > ?
            ORDER BY b.seq`,
        )
        .all<{ id: string; traveller_id: string; total: number }>(accountId, dateText(now));
      for (const stay of stays) {
        await this.database
          .prepare(
            "UPDATE bookings SET status = 'cancelled', cancelled_by = 'platform', cancelled_at = ?, refundable = ? WHERE id = ?",
          )
          .run(at, stay.total, stay.id);
        await this.database.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(stay.id);
        await recordStatus(this.database, stay.id, 'cancelled', null, at);
        const notice = await this.notices.recordCancellation(stay.id, stay.traveller_id, at);
        if (notice) {
          notices.push(notice);
        }
      }
    });
    // Sent once the cancellations are committed; a server killed before this sends them when it starts again.
    for (const notice of notices) {
      await this.notices.deliver(notice);
    }
    return this.get(accountId);
  }

  /** Reinstates the account. Refused (404) when unknown, (409) for an account that is not suspended, a closed one included. */
  async reinstate(accountId: string, administratorId: string, note: string): Promise<AccountRead> {
    await inTransaction(this.database, async () => {
      const row = await this.row(accountId);
      if (row.closed_at !== null || row.suspended_at === null) {
        throw new Refusal(409, 'the account is not suspended');
      }
      await this.database.prepare('UPDATE accounts SET suspended_at = NULL WHERE id = ?').run(accountId);
      const at = new Date(clockNow()).toISOString();
      await this.log(accountId, 'reinstated', note, administratorId, at);
      await recordDecision(this.database, {
        at,
        adminId: administratorId,
        action: 'account-reinstated',
        subjectId: accountId,
        note,
      });
    });
    return this.get(accountId);
  }

  private async log(accountId: string, action: string, note: string, by: string, at: string): Promise<void> {
    await this.database
      .prepare('INSERT INTO account_suspensions (account_id, action, note, by_account, at) VALUES (?, ?, ?, ?, ?)')
      .run(accountId, action, note, by, at);
  }

  private async row(id: string): Promise<AccountRow> {
    const row = await this.database
      .prepare('SELECT id, email, roles, closed_at, suspended_at FROM accounts WHERE id = ?')
      .get<AccountRow>(id);
    if (!row) {
      throw new Refusal(404, 'there is no such account');
    }
    return row;
  }
}

function toRead(row: AccountRow): AccountRead {
  const status: AccountStatus = row.closed_at !== null ? 'closed' : row.suspended_at !== null ? 'suspended' : 'active';
  return {
    id: row.id,
    email: row.closed_at !== null ? null : row.email,
    roles: JSON.parse(row.roles) as Role[],
    status,
  };
}
