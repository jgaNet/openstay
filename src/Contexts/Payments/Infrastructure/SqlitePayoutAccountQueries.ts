import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { PayoutAccountView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountQueries } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountQueries';

/** The payout accounts as read models, over the table the repository keeps (SqlitePayoutAccounts). */
export class SqlitePayoutAccountQueries implements IPayoutAccountQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findViewByHost(hostId: string): Promise<PayoutAccountView | null> {
    const row = this.database.connection
      .prepare('SELECT id, status, onboarding_url FROM payout_accounts WHERE host_id = ?')
      .get(hostId) as { id: string; status: PayoutAccountStatus; onboarding_url: string } | undefined;
    return row ? { id: row.id, status: row.status, onboardingUrl: row.onboarding_url } : null;
  }
}
