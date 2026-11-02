import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { PayoutAccountView } from '@Contexts/Payments/Application/ReadModel/PayoutAccountView';

/** What Payments reads of payout accounts, from the reader connection: committed rows only. */
export class SqlitePayoutAccountQueries implements IPayoutAccountQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async ofHost(hostId: string): Promise<PayoutAccountView | undefined> {
    const row = this.db.reader
      .prepare('SELECT id, status, onboarding_url FROM payout_accounts WHERE host_id = ?')
      .get(hostId) as { id: string; status: string; onboarding_url: string } | undefined;
    return row ? { id: row.id, status: row.status, onboardingUrl: row.onboarding_url } : undefined;
  }
}
