import { clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { inTransaction } from '../transactions';

/** How a dispute closed at the provider: the bank's decision went the host's way (`won`), or against it (`lost`). */
export type DisputeOutcome = 'won' | 'lost';

/** A dispute the provider reports: its own id, the id of the payment it disputes there, and the amount disputed, in cents. */
export interface ProviderDisputeEvent {
  id: string;
  payment: string;
  amount: number;
}

/** Whether a payment has a dispute open at the provider: a `dispute.created` was applied, and no close of it yet. */
export async function disputedOf(database: Database, paymentId: string): Promise<boolean> {
  return (
    (await database.prepare("SELECT 1 FROM disputes WHERE payment_id = ? AND status = 'open'").get(paymentId)) !==
    undefined
  );
}

/**
 * The outcome of a payment's most recent closed dispute, or `undefined` when none has closed. Read by a payment as `dispute`.
 */
export async function disputeOutcomeOf(database: Database, paymentId: string): Promise<DisputeOutcome | undefined> {
  const row = (await database
    .prepare(
      "SELECT status FROM disputes WHERE payment_id = ? AND status IN ('won', 'lost') ORDER BY settled_at DESC NULLS LAST, seq DESC LIMIT 1",
    )
    .get(paymentId)) as unknown as { status: DisputeOutcome } | undefined;
  return row?.status;
}

/**
 * The disputes of the payments. A dispute is opened by the provider's `dispute.created` and closed by its `dispute.closed`, won or
 * lost. Either webhook may arrive first: a close that comes before its creation is kept as closed, and the creation then changes
 * nothing; a close of a dispute already closed changes nothing. A dispute about a payment OpenStay does not hold is left alone.
 */
export class Disputes {
  constructor(private readonly database: Database) {}

  /** Applies the provider's report that a dispute was created: it is open, unless the dispute is already known. */
  async applyCreated(report: ProviderDisputeEvent): Promise<void> {
    await inTransaction(this.database, async () => {
      const payment = await this.paymentOf(report.payment);
      if (payment === undefined) {
        return;
      }
      await this.database
        .prepare(
          `INSERT INTO disputes (id, payment_id, booking_id, provider_id, amount, status, created_at, currency)
             VALUES (?, ?, ?, ?, ?, 'open', ?, ?) ON CONFLICT DO NOTHING`,
        )
        .run(randomUUID(), payment.id, payment.booking_id, report.id, report.amount, clockIso(), payment.currency);
    });
  }

  /** Applies the provider's report that a dispute closed with `outcome`, at `settledAt`. */
  async applyClosed(report: ProviderDisputeEvent, outcome: DisputeOutcome, settledAt: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const known = (await this.database
        .prepare('SELECT id FROM disputes WHERE provider_id = ?')
        .get(report.id)) as unknown as { id: string } | undefined;
      if (known !== undefined) {
        await this.database
          .prepare("UPDATE disputes SET status = ?, settled_at = ? WHERE id = ? AND status = 'open'")
          .run(outcome, settledAt, known.id);
        return;
      }
      const payment = await this.paymentOf(report.payment);
      if (payment === undefined) {
        return;
      }
      await this.database
        .prepare(
          `INSERT INTO disputes (id, payment_id, booking_id, provider_id, amount, status, created_at, settled_at, currency)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          payment.id,
          payment.booking_id,
          report.id,
          report.amount,
          outcome,
          clockIso(),
          settledAt,
          payment.currency,
        );
    });
  }

  /** The id, booking and currency of the payment the provider names, or `undefined` when OpenStay holds no such payment. */
  private async paymentOf(
    providerPaymentId: string,
  ): Promise<{ id: string; booking_id: string; currency: string } | undefined> {
    return await this.database
      .prepare('SELECT id, booking_id, currency FROM payments WHERE provider_id = ?')
      .get<{ id: string; booking_id: string; currency: string }>(providerPaymentId);
  }
}
