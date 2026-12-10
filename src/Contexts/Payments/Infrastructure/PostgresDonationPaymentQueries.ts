import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  DonationPaymentStatus,
  DonationPaymentView,
} from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentReadModels';
import { IDonationPaymentQueries } from '@Contexts/Payments/Domain/DonationPayment/Ports/IDonationPaymentQueries';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { NoPaymentProvider } from '@Contexts/Payments/Infrastructure/NoPaymentProvider';
import { DONATION_PAYMENTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresDonationPayments';
import {
  DonationSubscriptionStatus,
  DonationSubscriptionView,
} from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionReadModels';
import { IDonationSubscriptionQueries } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionQueries';
import { DONATION_SUBSCRIPTIONS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresDonationSubscriptions';

type ViewRow = { donation_id: string; pay_url: string | null; status: DonationPaymentStatus };

/**
 * The donation payments as the read side shows them: what Sustainability's port `DonationPayments` is answered with (feature 80). A
 * `requested` payment has no page yet: `payUrl` is `null` until the provider answered. A monthly donation's subscription is answered
 * the same way, with the page its first month is paid at (ADR 139).
 */
export class PostgresDonationPaymentQueries implements IDonationPaymentQueries, IDonationSubscriptionQueries {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly provider: IPaymentProvider,
  ) {
    database.declare('payments', DONATION_PAYMENTS_SCHEMA);
    database.declare('payments', DONATION_SUBSCRIPTIONS_SCHEMA);
  }

  /** Whether the server has a payment provider: a donation is refused without one (feature 80). */
  async providerAvailable(): Promise<boolean> {
    return !(this.provider instanceof NoPaymentProvider);
  }

  async findByDonation(donationId: string): Promise<DonationPaymentView | null> {
    const row = await this.database.get<ViewRow>(
      'SELECT donation_id, pay_url, status FROM donation_payments WHERE donation_id = ?',
      donationId,
    );
    return row ? { donationId: row.donation_id, payUrl: row.pay_url, status: row.status } : null;
  }

  async findByMonthlyDonation(monthlyDonationId: string): Promise<DonationSubscriptionView | null> {
    const row = await this.database.get<{
      monthly_donation_id: string;
      pay_url: string | null;
      status: DonationSubscriptionStatus;
    }>(
      'SELECT monthly_donation_id, pay_url, status FROM donation_subscriptions WHERE monthly_donation_id = ?',
      monthlyDonationId,
    );
    return row ? { monthlyDonationId: row.monthly_donation_id, payUrl: row.pay_url, status: row.status } : null;
  }
}
