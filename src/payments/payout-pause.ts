import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';

/** The longest reason of a pause, in characters (code points). */
export const MAX_PAUSE_REASON = 500;

/** The subject of the pause's entries in the audit log: every pause and resume is about the payouts as a whole. */
export const PAUSE_SUBJECT = 'payouts';

/**
 * The advisory lock every payout ask holds shared while it is sent to the provider (see `Payouts.send`). A pause takes it
 * exclusively, so it is answered only once no ask is under way, and no ask begins after it.
 */
export const PAYOUT_ASK_LOCK = 7394022;

/** The pause as an administrator reads it: whether the payouts are paused, since when, and why. `null` when they are not. */
export interface PayoutPauseStatus {
  paused: boolean;
  since: string | null;
  reason: string | null;
}

/**
 * Pausing every payout (request 100). While paused no server sends any payout to the provider: a booking's, a weekly one, or one
 * replacing a failed one. What is owed waits, and is paid once an administrator resumes. Payments, refunds and webhooks go on, and a
 * payout sent before the pause is still followed up by its webhook. The pause is one row of the database, so it holds across a
 * restart and on every server sharing the database. Each pause and each resume is an entry of the audit log.
 */
export class PayoutPause {
  constructor(private readonly database: Database) {}

  /** The pause as it stands now. */
  async status(): Promise<PayoutPauseStatus> {
    const row = await this.database.prepare('SELECT since, reason FROM payout_pauses').get();
    if (row === undefined) {
      return { paused: false, since: null, reason: null };
    }
    return { paused: true, since: row.since as string, reason: row.reason as string };
  }

  /** Whether the payouts are paused now. */
  async isPaused(): Promise<boolean> {
    return (await this.status()).paused;
  }

  /**
   * Pauses every payout, with the reason given, and writes its entry of the audit log in the same transaction. Refused (409) while
   * they are already paused, in which case nothing is written. It waits for every payout ask under way to finish first.
   */
  async pause(administratorId: string, reason: string): Promise<PayoutPauseStatus> {
    return inTransaction(this.database, async () => {
      await this.database.prepare('SELECT pg_advisory_xact_lock(?)').get(PAYOUT_ASK_LOCK);
      if (await this.isPaused()) {
        throw new Refusal(409, 'the payouts are already paused');
      }
      const at = clockIso();
      await this.database
        .prepare('INSERT INTO payout_pauses (since, reason, admin_id) VALUES (?, ?, ?)')
        .run(at, reason, administratorId);
      await recordDecision(this.database, {
        at,
        adminId: administratorId,
        action: 'payouts-paused',
        subjectId: PAUSE_SUBJECT,
        note: reason,
      });
      return { paused: true, since: at, reason };
    });
  }

  /**
   * Resumes the payouts, and writes its entry of the audit log in the same transaction. Refused (409) when they are not paused, in
   * which case nothing is written. What came due during the pause is paid at the next run of the background work.
   */
  async resume(administratorId: string): Promise<PayoutPauseStatus> {
    return inTransaction(this.database, async () => {
      if (!(await this.isPaused())) {
        throw new Refusal(409, 'the payouts are not paused');
      }
      await this.database.prepare('DELETE FROM payout_pauses').run();
      await recordDecision(this.database, {
        at: clockIso(),
        adminId: administratorId,
        action: 'payouts-resumed',
        subjectId: PAUSE_SUBJECT,
        note: null,
      });
      return { paused: false, since: null, reason: null };
    });
  }
}
