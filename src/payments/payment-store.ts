import type { DatabaseSync } from 'node:sqlite';
import type { Dispute } from './dispute';
import type { Payment, PaymentStatus } from './payment';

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
  constructor(private readonly db: DatabaseSync) {}

  /** The payments of a booking, the oldest first. */
  forBooking(bookingId: string): Payment[] {
    const rows = this.db
      .prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY rowid ASC')
      .all(bookingId) as unknown as PaymentRow[];
    return rows.map(toPayment);
  }

  /**
   * Keeps a payment the provider made, as `requires_payment`. A payment kept already, by its id, is kept as it is, so that
   * asking the provider again for the same payment changes nothing. Answers the payment kept.
   */
  keep(payment: Payment): Payment {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO payments (id, booking_id, amount, status, pay_url, action_url, fee, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        payment.id,
        payment.bookingId,
        payment.amount,
        payment.status,
        payment.payUrl,
        payment.actionUrl ?? null,
        payment.fee ?? null,
        payment.createdAt,
      );
    const row = this.db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id) as PaymentRow | undefined;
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
  markRequiresAction(id: string, actionUrl: string): void {
    this.db
      .prepare(
        "UPDATE payments SET status = 'requires_action', action_url = ? WHERE id = ? AND status IN ('requires_payment', 'requires_action')",
      )
      .run(actionUrl, id);
  }

  /**
   * The provider says the payment succeeded, with its fee, at `at`, when its webhook was handled. Success is final: a
   * payment already succeeded is left as it is, with the time it first succeeded, and one that failed may still succeed.
   * An unknown payment changes nothing.
   */
  markSucceeded(id: string, fee: number, at: string): void {
    this.db
      .prepare(
        "UPDATE payments SET status = 'succeeded', action_url = NULL, fee = ?, paid_at = ? WHERE id = ? AND status != 'succeeded'",
      )
      .run(fee, at, id);
  }

  /**
   * The provider says the payment failed. Only a payment still waiting for payment or for action can fail: a succeeded one
   * stays paid.
   */
  markFailed(id: string): void {
    this.db
      .prepare(
        "UPDATE payments SET status = 'failed', action_url = NULL WHERE id = ? AND status IN ('requires_payment', 'requires_action')",
      )
      .run(id);
  }

  /**
   * The disputes of a booking's payments, the oldest first. A dispute the provider closed before it was seen open is listed
   * too, with its outcome.
   */
  disputesOf(bookingId: string): Dispute[] {
    const rows = this.db
      .prepare('SELECT * FROM disputes WHERE booking_id = ? ORDER BY rowid ASC')
      .all(bookingId) as unknown as DisputeRow[];
    return rows.map(toDispute);
  }

  /**
   * The provider says a dispute of the payment `paymentId`, of `amount` cents, was created, at `at`. It is kept open. A
   * dispute kept already, by its id, is kept as it is, so a dispute closed is never opened again. An unknown payment
   * changes nothing.
   */
  openDispute(id: string, paymentId: string, amount: number, at: string): void {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO disputes (id, payment_id, booking_id, amount, status, created_at) SELECT ?, payments.id, payments.booking_id, ?, 'open', ? FROM payments WHERE payments.id = ?",
      )
      .run(id, amount, at, paymentId);
  }

  /**
   * The provider says the dispute `id` closed, `won` or `lost`, at `at`. Closing is final: a dispute already closed keeps its
   * outcome. A dispute the provider closes before it was seen open is kept closed, if its payment is known; an unknown
   * payment changes nothing.
   */
  closeDispute(id: string, paymentId: string, amount: number, outcome: 'won' | 'lost', at: string): void {
    const result = this.db
      .prepare("UPDATE disputes SET status = ?, closed_at = ? WHERE id = ? AND status = 'open'")
      .run(outcome, at, id);
    if (Number(result.changes) === 0) {
      this.db
        .prepare(
          'INSERT OR IGNORE INTO disputes (id, payment_id, booking_id, amount, status, created_at, closed_at) SELECT ?, payments.id, payments.booking_id, ?, ?, ?, ? FROM payments WHERE payments.id = ?',
        )
        .run(id, amount, outcome, at, at, paymentId);
    }
  }

  /** Whether the host declared the booking `bookingId` paid directly. */
  isDeclared(bookingId: string): boolean {
    return this.db.prepare('SELECT 1 FROM declared_payments WHERE booking_id = ?').get(bookingId) !== undefined;
  }

  /**
   * Keeps the host `byAccountId` declaring the booking `bookingId` paid directly, at `at`. A booking declared already keeps
   * its first declaration, so this answers `true` only when it was not declared before. Call it inside a transaction with
   * the checks that make a declaration allowed.
   */
  declare(bookingId: string, byAccountId: string, at: string): boolean {
    const result = this.db
      .prepare('INSERT OR IGNORE INTO declared_payments (booking_id, declared_by, declared_at) VALUES (?, ?, ?)')
      .run(bookingId, byAccountId, at);
    return Number(result.changes) === 1;
  }
}
