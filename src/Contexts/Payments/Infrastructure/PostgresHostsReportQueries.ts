import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PaidPaymentLine } from '@Contexts/Payments/Domain/HostsReport/HostsReport';
import { IHostsReportQueries } from '@Contexts/Payments/Domain/HostsReport/Ports/IHostsReportQueries';
import { PAYMENT_REFUNDS_SCHEMA, PAYMENTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayments';

type PaidRow = { booking_id: string; amount: string | number; fee: string | number; refunded: string | number };

/**
 * The payments the provider made, read from the payments table and its refunds (feature 94). A payment declared paid by its host has the
 * status `declared`, so it is not among them; a refund counts only once it succeeded (`refunded`).
 */
export class PostgresHostsReportQueries implements IHostsReportQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PAYMENTS_SCHEMA);
    database.declare('payments', PAYMENT_REFUNDS_SCHEMA);
  }

  async paidPayments(): Promise<PaidPaymentLine[]> {
    const rows = await this.database.all<PaidRow>(
      `SELECT p.booking_id AS booking_id, p.amount AS amount, p.fee AS fee,
              COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.payment_id = p.id AND r.status = 'refunded'), 0) AS refunded
         FROM payments p
        WHERE p.status = 'paid'`,
    );
    return rows.map(row => ({
      bookingId: row.booking_id,
      amount: Number(row.amount),
      fee: Number(row.fee),
      refunded: Number(row.refunded),
    }));
  }
}
