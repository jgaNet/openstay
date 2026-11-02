import type { DatabaseSync } from 'node:sqlite';
import { AccountStatus, PaymentProvider } from './provider';

/** A host's payout account as the host sees it: the provider's id, its status, and where the host finishes onboarding. */
export interface PayoutAccount {
  id: string;
  status: AccountStatus;
  onboardingUrl: string;
}

interface Row {
  id: string;
  status: AccountStatus;
  onboarding_url: string;
}

/** The payout accounts the application keeps: one per host, opened at the payment provider and kept as it gave them. */
export class PayoutAccounts {
  constructor(private readonly database: DatabaseSync) {}

  /** The host's account, as it stands; `undefined` while the host has none. */
  forHost(hostId: string): PayoutAccount | undefined {
    const row = this.database
      .prepare('SELECT id, status, onboarding_url FROM payout_accounts WHERE host_id = ?')
      .get(hostId) as Row | undefined;
    return row === undefined ? undefined : { id: row.id, status: row.status, onboardingUrl: row.onboarding_url };
  }

  /**
   * Gives the host's account, opening it at the provider first when the host has none. Answers whether this call opened it.
   * The provider is asked with a key that is the host's alone, so a request repeated, or made twice at once, gets the same
   * account at the provider, and the database keeps one row for the host either way.
   */
  async open(hostId: string, provider: PaymentProvider): Promise<{ account: PayoutAccount; opened: boolean }> {
    const existing = this.forHost(hostId);
    if (existing !== undefined) {
      return { account: existing, opened: false };
    }
    const fromProvider = await provider.openAccount(hostId, `payout-account:${hostId}`);
    const inserted = this.database
      .prepare(
        'INSERT OR IGNORE INTO payout_accounts (host_id, id, status, onboarding_url, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(hostId, fromProvider.id, fromProvider.status, fromProvider.onboardingUrl, new Date().toISOString());
    const account = this.forHost(hostId)!;
    return { account, opened: inserted.changes === 1 };
  }

  /**
   * Applies a status the provider reports for one of the accounts, as its `account.updated` webhook says it, `at` being when
   * the provider created that event (unix seconds). An event older than the last one applied does not change the status, so
   * events arriving out of order leave the newest one in place. An account this application does not hold is left alone.
   */
  applyProviderStatus(providerAccountId: string, status: AccountStatus, at: number): void {
    this.database
      .prepare(
        'UPDATE payout_accounts SET status = ?, status_at = ? WHERE id = ? AND (status_at IS NULL OR status_at <= ?)',
      )
      .run(status, at, providerAccountId, at);
  }
}
