import type { Database } from '../database';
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
  constructor(private readonly db: Database) {}

  async findByHost(hostId: string): Promise<PayoutAccount | undefined> {
    const row = await this.db.get<PayoutAccountRow>('SELECT * FROM payout_accounts WHERE host_id = $1', [hostId]);
    return row && toPayoutAccount(row);
  }

  /**
   * Keeps the account the provider opened for its host. A host has one account: when one is kept already, it is kept and
   * `account` is not. Answers the account the host has.
   */
  async keep(account: PayoutAccount): Promise<PayoutAccount> {
    await this.db.run(
      'INSERT INTO payout_accounts (id, host_id, status, onboarding_url, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
      [account.id, account.hostId, account.status, account.onboardingUrl, new Date().toISOString()],
    );
    const kept = await this.findByHost(account.hostId);
    if (kept === undefined) {
      throw new Error(`the payout account of host ${account.hostId} was not kept`);
    }
    return kept;
  }

  /** Sets the status of the account the provider names. An account it does not know changes nothing. */
  async setStatus(id: string, status: PayoutStatus): Promise<void> {
    await this.db.run('UPDATE payout_accounts SET status = $1 WHERE id = $2', [status, id]);
  }
}
