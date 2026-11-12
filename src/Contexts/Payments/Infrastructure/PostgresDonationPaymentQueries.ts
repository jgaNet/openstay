import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  DonationPaymentStatus,
  DonationPaymentView,
} from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentReadModels';
import { IDonationPaymentQueries } from '@Contexts/Payments/Domain/DonationPayment/Ports/IDonationPaymentQueries';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { NoPaymentProvider } from '@Contexts/Payments/Infrastructure/NoPaymentProvider';
import { DONATION_PAYMENTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresDonationPayments';

type ViewRow = { donation_id: string; pay_url: string | null; status: DonationPaymentStatus };

/**
 * The donation payments as the read side shows them: what Sustainability's port `DonationPayments` is answered with (feature 80). A
 * `requested` payment has no page yet: `payUrl` is `null` until the provider answered.
 */
export class PostgresDonationPaymentQueries implements IDonationPaymentQueries {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly provider: IPaymentProvider,
  ) {
    database.declare('payments', DONATION_PAYMENTS_SCHEMA);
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
}
