import type { Database } from '../database';
import type { Account } from '../accounts/accounts';
import { dayOf } from '../dates';
import { HttpError } from '../http';
import { TRANSACTION_TYPES, type PaymentProvider, type TransactionType } from '../payments/provider';
import { requireAdministrator } from './administrators';

/** A mismatch: a movement the two sides do not agree on, with each side's amount in cents, or `null` where the side has none. */
export interface Mismatch {
  type: TransactionType;
  reference: string;
  provider: number | null;
  openstay: number | null;
}

/** The reconciliation of a day: how many movements agree, and every one that does not. */
export interface Reconciliation {
  date: string;
  matched: number;
  mismatches: Mismatch[];
}

/** One movement as a side of the comparison has it: its type, its reference, and an amount in cents, money in positive. */
interface Movement {
  type: TransactionType;
  reference: string;
  amount: number;
}

/**
 * Every movement of money OpenStay saw on a day, signed as the provider signs it: a payment's `charge`, the provider's `fee` for it
 * (negative), a `succeeded` refund (negative), a lost `dispute` (negative), and a `paid` payout (negative). A movement is on the UTC
 * day the provider gave it, as the host statement dates them. A charge, fee, refund or dispute is for its booking, so its reference is
 * the booking's id. A payout is for what the provider was asked to pay, so its reference is the batch's: the booking's id when one
 * booking is paid, else the batch's own id, as it is at the provider.
 */
const MOVEMENTS_ON = `
  SELECT 'charge' AS type, booking_id AS reference, amount FROM payments
   WHERE status = 'paid' AND substr(paid_at, 1, 10) = ?
  UNION ALL
  SELECT 'fee', booking_id, -fee FROM payments
   WHERE status = 'paid' AND substr(paid_at, 1, 10) = ?
  UNION ALL
  SELECT 'refund', booking_id, -amount FROM refunds
   WHERE status = 'succeeded' AND substr(settled_at, 1, 10) = ?
  UNION ALL
  SELECT 'dispute', booking_id, -amount FROM disputes
   WHERE outcome = 'lost' AND substr(closed_at, 1, 10) = ?
  UNION ALL
  SELECT 'payout', reference, -amount FROM payout_batches
   WHERE status = 'paid' AND substr(settled_at, 1, 10) = ?`;

/** The order mismatches are listed in: the order the transaction types are declared in. */
const TYPE_ORDER = new Map(TRANSACTION_TYPES.map((type, index) => [type, index]));

/** The movements of one side, summed by their type and reference. A movement of no money is not one, so it is left out. */
function summed(movements: Movement[]): Map<string, Movement> {
  const totals = new Map<string, Movement>();
  for (const movement of movements) {
    if (movement.amount === 0) {
      continue;
    }
    const key = JSON.stringify([movement.type, movement.reference]);
    const total = totals.get(key)?.amount ?? 0;
    totals.set(key, { type: movement.type, reference: movement.reference, amount: total + movement.amount });
  }
  return totals;
}

/**
 * Reconciles a day: what the provider says moved on it against what OpenStay saw move. Movements are matched by their type and
 * reference; a pair agrees when the amounts on each side, added up, are the same. Only an administrator may reconcile.
 */
export class Reconciliations {
  /** `provider` is `undefined` on a server with no provider: there is nothing to reconcile against. */
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
    private readonly administrators: ReadonlySet<string>,
  ) {}

  /**
   * The reconciliation of the day in `query.date`, a `YYYY-MM-DD` date. Anyone who is not an administrator is `403`; a missing or
   * mistyped date is `400`; without a provider it is `503`, and a provider that does not answer is `502`.
   */
  async reconcile(actor: Account, query: Record<string, unknown>): Promise<Reconciliation> {
    requireAdministrator(actor, this.administrators);
    const date = query.date;
    if (typeof date !== 'string' || dayOf(date) === undefined) {
      throw new HttpError(400, 'date is required, as YYYY-MM-DD');
    }
    if (this.provider === undefined) {
      throw new HttpError(503, 'reconciliation is not set up: the server has no payment provider');
    }
    const listed = await this.provider.listTransactions(date);
    const provider = summed(listed);
    const openstay = summed(await this.movementsOn(date));

    let matched = 0;
    const mismatches: Mismatch[] = [];
    for (const key of new Set([...provider.keys(), ...openstay.keys()])) {
      const fromProvider = provider.get(key);
      const fromOpenStay = openstay.get(key);
      if (fromProvider !== undefined && fromOpenStay !== undefined && fromProvider.amount === fromOpenStay.amount) {
        matched++;
        continue;
      }
      const seen = (fromProvider ?? fromOpenStay)!;
      mismatches.push({
        type: seen.type,
        reference: seen.reference,
        provider: fromProvider?.amount ?? null,
        openstay: fromOpenStay?.amount ?? null,
      });
    }
    mismatches.sort(
      (a, b) => TYPE_ORDER.get(a.type)! - TYPE_ORDER.get(b.type)! || a.reference.localeCompare(b.reference),
    );
    return { date, matched, mismatches };
  }

  /** Every movement OpenStay saw on `date`, as the provider would sign it. */
  private movementsOn(date: string): Promise<Movement[]> {
    return this.database.all<Movement>(MOVEMENTS_ON, [date, date, date, date, date]);
  }
}
