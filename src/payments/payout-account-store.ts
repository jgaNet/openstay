import type { DatabaseSync } from 'node:sqlite';
import type { PayoutStatus } from './payment-provider';

/** A host's payout account: the one the provider opened for them, with its status as the provider last said it. */
export interface PayoutAccount {
  readonly id: string;
  readonly hostId: string;
  readonly status: PayoutStatus;
  readonly onboardingUrl: string;
}

interface PayoutAccountRow {
  id: string;
  host_id: string;
  status: PayoutStatus;
  onboarding_url: string;
}

function toPayoutAccount(row: PayoutAccountRow): PayoutAccount {
  return { id: row.id, hostId: row.host_id, status: row.status, onboardingUrl: row.onboarding_url };
}

/** Reads and writes payout accounts in the database. */
export class PayoutAccountStore {
  constructor(private readonly db: DatabaseSync) {}

  findByHost(hostId: string): PayoutAccount | undefined {
    const row = this.db.prepare('SELECT * FROM payout_accounts WHERE host_id = ?').get(hostId) as
      PayoutAccountRow | undefined;
    return row && toPayoutAccount(row);
  }

  /**
   * Keeps the account the provider opened for its host. A host has one account: when one is kept already, it is kept and
   * `account` is not. Answers the account the host has.
   */
  keep(account: PayoutAccount): PayoutAccount {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO payout_accounts (id, host_id, status, onboarding_url, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(account.id, account.hostId, account.status, account.onboardingUrl, new Date().toISOString());
    const kept = this.findByHost(account.hostId);
    if (kept === undefined) {
      throw new Error(`the payout account of host ${account.hostId} was not kept`);
    }
    return kept;
  }

  /** Sets the status of the account the provider names. An account it does not know changes nothing. */
  setStatus(id: string, status: PayoutStatus): void {
    this.db.prepare('UPDATE payout_accounts SET status = ? WHERE id = ?').run(status, id);
  }
}
