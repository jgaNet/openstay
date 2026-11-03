import type { Database } from '../database';
import type { Dispute } from './dispute';
import type { Payment, PaymentStatus } from './payment';
import { issueReceipt } from './receipt-store';

interface DisputeRow {
  id: string;
  payment_id: string;
  booking_id: string;
  amount: number;
  status: Dispute['status'];
  created_at: string;
  closed_at: string | null;
}

function toDispute(row: DisputeRow): Dispute {
  const dispute: Dispute = {
    id: row.id,
    paymentId: row.payment_id,
    bookingId: row.booking_id,
    amount: row.amount,
    status: row.status,
    createdAt: row.created_at,
  };
  return row.closed_at === null ? dispute : { ...dispute, closedAt: row.closed_at };
}

interface PaymentRow {
  id: string;
  booking_id: string;
  amount: number;
  status: PaymentStatus;
  pay_url: string;
  action_url: string | null;
  fee: number | null;
  created_at: string;
}

function toPayment(row: PaymentRow): Payment {
  const payment: Payment = {
    id: row.id,
    bookingId: row.booking_id,
    amount: row.amount,
    status: row.status,
    payUrl: row.pay_url,
    createdAt: row.created_at,
  };
  const withAction = row.action_url === null ? payment : { ...payment, actionUrl: row.action_url };
  return row.fee === null ? withAction : { ...withAction, fee: row.fee };
}

/** Reads and writes payments in the database. */
export class PaymentStore {
  constructor(private readonly db: Database) {}

  /** The payments of a booking, the oldest first. */
  async forBooking(bookingId: string): Promise<Payment[]> {
    const rows = await this.db.all<PaymentRow>('SELECT * FROM payments WHERE booking_id = $1 ORDER BY seq ASC', [
      bookingId,
    ]);
    return rows.map(toPayment);
  }

  /**
   * Keeps a payment the provider made, as `requires_payment`. A payment kept already, by its id, is kept as it is, so that
   * asking the provider again for the same payment changes nothing. Answers the payment kept.
   */
  async keep(payment: Payment): Promise<Payment> {
    await this.db.run(
      'INSERT INTO payments (id, booking_id, amount, status, pay_url, action_url, fee, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING',
      [
        payment.id,
        payment.bookingId,
        payment.amount,
        payment.status,
        payment.payUrl,
        payment.actionUrl ?? null,
        payment.fee ?? null,
        payment.createdAt,
      ],
    );
    const row = await this.db.get<PaymentRow>('SELECT * FROM payments WHERE id = $1', [payment.id]);
    if (row === undefined) {
      throw new Error(`the payment ${payment.id} was not kept`);
    }
    return toPayment(row);
  }

  /**
   * The provider says the payment requires action at `actionUrl`, where the traveller acts. Only a payment still waiting
   * for payment or for action takes it: a later one carries the page the provider gives then. An unknown payment changes
   * nothing.
   */
  async markRequiresAction(id: string, actionUrl: string): Promise<void> {
    await this.db.run(
      "UPDATE payments SET status = 'requires_action', action_url = $1 WHERE id = $2 AND status IN ('requires_payment', 'requires_action')",
      [actionUrl, id],
    );
  }

  /**
   * The provider says the payment succeeded, with its fee, at `at`, when its webhook was handled. Success is final: a
   * payment already succeeded is left as it is, with the time it first succeeded, and one that failed may still succeed.
   * An unknown payment changes nothing.
   */
  async markSucceeded(id: string, fee: number, at: string): Promise<void> {
    // The receipt of a success is kept with it, in one transaction, and only for a success that is new.
    await this.db.transaction(async () => {
      const changed = await this.db.run(
        "UPDATE payments SET status = 'succeeded', action_url = NULL, fee = $1, paid_at = $2 WHERE id = $3 AND status != 'succeeded'",
        [fee, at, id],
      );
      if (changed === 1) {
        await issueReceipt(this.db, 'payment', id, at);
      }
    });
  }

  /**
   * The provider says the payment failed. Only a payment still waiting for payment or for action can fail: a succeeded one
   * stays paid.
   */
  async markFailed(id: string): Promise<void> {
    await this.db.run(
      "UPDATE payments SET status = 'failed', action_url = NULL WHERE id = $1 AND status IN ('requires_payment', 'requires_action')",
      [id],
    );
  }

  /**
   * The disputes of a booking's payments, the oldest first. A dispute the provider closed before it was seen open is listed
   * too, with its outcome.
   */
  async disputesOf(bookingId: string): Promise<Dispute[]> {
    const rows = await this.db.all<DisputeRow>('SELECT * FROM disputes WHERE booking_id = $1 ORDER BY seq ASC', [
      bookingId,
    ]);
    return rows.map(toDispute);
  }

  /**
   * The provider says a dispute of the payment `paymentId`, of `amount` cents, was created, at `at`. It is kept open. A
   * dispute kept already, by its id, is kept as it is, so a dispute closed is never opened again. An unknown payment
   * changes nothing.
   */
  async openDispute(id: string, paymentId: string, amount: number, at: string): Promise<void> {
    await this.db.run(
      "INSERT INTO disputes (id, payment_id, booking_id, amount, status, created_at) SELECT $1, payments.id, payments.booking_id, $2::integer, 'open', $3 FROM payments WHERE payments.id = $4 ON CONFLICT DO NOTHING",
      [id, amount, at, paymentId],
    );
  }

  /**
   * The provider says the dispute `id` closed, `won` or `lost`, at `at`. Closing is final: a dispute already closed keeps its
   * outcome. A dispute the provider closes before it was seen open is kept closed, if its payment is known; an unknown
   * payment changes nothing.
   */
  async closeDispute(
    id: string,
    paymentId: string,
    amount: number,
    outcome: 'won' | 'lost',
    at: string,
  ): Promise<void> {
    const changed = await this.db.run(
      "UPDATE disputes SET status = $1, closed_at = $2 WHERE id = $3 AND status = 'open'",
      [outcome, at, id],
    );
    if (changed === 0) {
      await this.db.run(
        'INSERT INTO disputes (id, payment_id, booking_id, amount, status, created_at, closed_at) SELECT $1, payments.id, payments.booking_id, $2::integer, $3, $4, $5 FROM payments WHERE payments.id = $6 ON CONFLICT DO NOTHING',
        [id, amount, outcome, at, at, paymentId],
      );
    }
  }

  /** Whether the host declared the booking `bookingId` paid directly. */
  async isDeclared(bookingId: string): Promise<boolean> {
    return (await this.db.get('SELECT 1 FROM declared_payments WHERE booking_id = $1', [bookingId])) !== undefined;
  }

  /**
   * Keeps the host `byAccountId` declaring the booking `bookingId` paid directly, at `at`. A booking declared already keeps
   * its first declaration, so this answers `true` only when it was not declared before. Call it inside a transaction with
   * the checks that make a declaration allowed.
   */
  async declare(bookingId: string, byAccountId: string, at: string): Promise<boolean> {
    const changed = await this.db.run(
      'INSERT INTO declared_payments (booking_id, declared_by, declared_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [bookingId, byAccountId, at],
    );
    return changed === 1;
  }
}
