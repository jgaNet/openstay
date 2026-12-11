import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PayoutAccountStatus, PayoutSchedule, Weekday } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { PayoutAccountView, PayoutScheduleView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountQueries } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountQueries';

/** The payout accounts as read models, over the table the repository keeps (PostgresPayoutAccounts). */
export class PostgresPayoutAccountQueries implements IPayoutAccountQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findViewByHost(hostId: string): Promise<PayoutAccountView | null> {
    const row = await this.database.get<{ id: string; status: PayoutAccountStatus; onboarding_url: string }>(
      'SELECT id, status, onboarding_url FROM payout_accounts WHERE host_id = ?',
      hostId,
    );
    return row ? { id: row.id, status: row.status, onboardingUrl: row.onboarding_url } : null;
  }

  async findProviderAccountByHost(hostId: string): Promise<string | null> {
    const row = await this.database.get<{ provider_account_id: string }>(
      'SELECT provider_account_id FROM payout_accounts WHERE host_id = ?',
      hostId,
    );
    return row ? row.provider_account_id : null;
  }

  async findScheduleByHost(hostId: string): Promise<PayoutScheduleView | null> {
    const row = await this.database.get<{ schedule: PayoutSchedule; weekday: Weekday | null }>(
      'SELECT schedule, weekday FROM payout_accounts WHERE host_id = ?',
      hostId,
    );
    return row ? { schedule: row.schedule, weekday: row.weekday } : null;
  }
}
