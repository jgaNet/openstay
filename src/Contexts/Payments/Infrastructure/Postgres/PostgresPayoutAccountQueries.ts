import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { PayoutAccountView, PayoutScheduleView } from '@Contexts/Payments/Application/ReadModel/PayoutAccountView';

/** What Payments reads of payout accounts, from the reader connection: committed rows only. */
export class PostgresPayoutAccountQueries implements IPayoutAccountQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async ofHost(hostId: string): Promise<PayoutAccountView | undefined> {
    const row = (await this.db.reader.get(
      'SELECT id, status, onboarding_url FROM payout_accounts WHERE host_id = ?',
      hostId,
    )) as { id: string; status: string; onboarding_url: string } | undefined;
    return row ? { id: row.id, status: row.status, onboardingUrl: row.onboarding_url } : undefined;
  }

  async scheduleOfHost(hostId: string): Promise<PayoutScheduleView | undefined> {
    const row = (await this.db.reader.get(
      'SELECT schedule, weekday FROM payout_accounts WHERE host_id = ?',
      hostId,
    )) as { schedule: 'daily' | 'weekly'; weekday: string | null } | undefined;
    return row ? { schedule: row.schedule, weekday: row.weekday } : undefined;
  }
}
