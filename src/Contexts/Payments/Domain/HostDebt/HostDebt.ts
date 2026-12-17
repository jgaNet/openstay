import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { HostDebtDeductedEvent, HostDebtIncurredEvent, HostDebtRestoredEvent } from './HostDebtEvents';
import { InvalidHostDebtAmount } from './HostDebtExceptions';
import { HostDebtMovementKind } from './HostDebtReadModels';

/** A movement of the debt, as it is stored: what moved, how much, and what it is about. */
export interface HostDebtMovement {
  id: string;
  kind: HostDebtMovementKind;
  amount: number;
  bookingId: string | null;
  /** The refund that made the host owe, for a movement `incurred`; null otherwise. */
  refundId: string | null;
  payoutId: string;
  at: string;
}

/** What a host owes Akoste in one currency, as it is stored. */
export interface HostDebtSnapshot {
  id: string;
  hostId: string;
  currency: string;
  movements: HostDebtMovement[];
  version: number;
}

/**
 * What a host owes Akoste in one currency (ADR 161). A payout pays what a booking earned when it was opened; a refund owed on the booking
 * after that (a claim decided for the traveller once the host was paid) is paid to the traveller from Akoste's balance, and the host owes
 * it back, up to what the payout paid for the booking. What is owed is deducted from the host's next payouts in the currency, never below
 * zero: what a payout cannot cover is carried over to the next. What was owed and what was deducted are two values, kept apart as
 * movements; the balance is read from them. A payout that failed moved no money: what it deducted is owed again, and what the host owed
 * because of a refund made after it is no longer owed, since the payout that gives way to it is computed after the refund.
 */
export class HostDebt extends AggregateRoot {
  readonly #hostId: string;
  readonly #currency: string;
  readonly #movements: HostDebtMovement[];

  private constructor(id: Id, fields: Omit<HostDebtSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#hostId = fields.hostId;
    this.#currency = fields.currency;
    this.#movements = fields.movements.map(movement => ({ ...movement }));
  }

  /** Opens the ledger of what a host owes in a currency, owing nothing: nothing is recorded, an empty ledger is not a fact. */
  static open({ hostId, currency }: { hostId: string; currency: string }): HostDebt {
    return new HostDebt(Id.generate(), { hostId, currency, movements: [] }, 0);
  }

  /** Rebuilds a debt from storage. It records nothing, and throws on a movement that is not a whole number of cents above zero. */
  static fromSnapshot(snapshot: HostDebtSnapshot): HostDebt {
    for (const movement of snapshot.movements) {
      if (!isWholeCents(movement.amount) || movement.amount < 1) {
        throw new Error(`A stored host debt movement is not a whole amount above zero: ${movement.id}`);
      }
    }
    const { id, version, ...fields } = snapshot;
    return new HostDebt(new Id(id), fields, version);
  }

  /**
   * A refund of `refunded` cents was owed on `bookingId` while its payout `payoutId` was opened, for `paidOut` cents of the booking: the
   * host owes what the refund takes of what the payout paid for the booking, which is the refund, or what is left of the payout's share
   * once earlier refunds after it are counted, if that is less. A refund already counted is nothing new; a refund that takes nothing
   * owes nothing. Records `HostDebtIncurred`, and answers what the host now owes because of it.
   */
  incur(
    refund: { refundId: string; bookingId: string; payoutId: string; refunded: unknown; paidOut: unknown },
    at: Date,
  ): IResult<number> {
    if (!isWholeCents(refund.refunded) || refund.refunded < 1) {
      return Result.fail(new InvalidHostDebtAmount(refund.refunded));
    }
    if (!isWholeCents(refund.paidOut)) return Result.fail(new InvalidHostDebtAmount(refund.paidOut));
    if (this.#movements.some(movement => movement.kind === 'incurred' && movement.refundId === refund.refundId)) {
      return Result.ok(0);
    }

    const already = this.#sum(
      movement =>
        movement.kind === 'incurred' &&
        movement.bookingId === refund.bookingId &&
        movement.payoutId === refund.payoutId,
    );
    const amount = Math.min(refund.refunded, refund.paidOut - already);
    if (amount < 1) return Result.ok(0);

    const movement = this.#move('incurred', amount, refund.payoutId, at, refund.bookingId, refund.refundId);
    this.record(
      HostDebtIncurredEvent.set({
        debtId: this._id.value,
        movementId: movement.id,
        hostId: this.#hostId,
        currency: this.#currency,
        bookingId: refund.bookingId,
        refundId: refund.refundId,
        payoutId: refund.payoutId,
        amount,
        owed: this.owed,
        at: movement.at,
      }),
    );
    return Result.ok(amount);
  }

  /**
   * A payout of `available` cents is opened for the host in the debt's currency: what is owed is deducted from it, up to all of it and
   * never below zero, the rest carried over to the next payout. A payout deducts once: asked again, it answers what it deducted. Records
   * `HostDebtDeducted` when something is deducted, and answers how much.
   */
  deduct(payoutId: string, available: unknown, at: Date): IResult<number> {
    if (!isWholeCents(available)) return Result.fail(new InvalidHostDebtAmount(available));
    const known = this.#movements.find(movement => movement.kind === 'deducted' && movement.payoutId === payoutId);
    if (known) return Result.ok(known.amount);

    const amount = Math.min(this.owed, available);
    if (amount < 1) return Result.ok(0);

    const movement = this.#move('deducted', amount, payoutId, at);
    this.record(
      HostDebtDeductedEvent.set({
        debtId: this._id.value,
        hostId: this.#hostId,
        currency: this.#currency,
        payoutId,
        amount,
        owed: this.owed,
        at: movement.at,
      }),
    );
    return Result.ok(amount);
  }

  /**
   * The provider said payout `payoutId` failed, and no money moved: what it deducted is owed again, and what the host owed because of a
   * refund made after it was opened is no longer owed (the payout that gives way to it pays the booking less every refund), up to what is
   * still owed. Heard twice, it changes nothing more. Records `HostDebtRestored` when anything moves.
   */
  payoutFailed(payoutId: string, at: Date): void {
    const restored =
      this.#sum(movement => movement.kind === 'deducted' && movement.payoutId === payoutId) -
      this.#sum(movement => movement.kind === 'restored' && movement.payoutId === payoutId);
    if (restored > 0) this.#move('restored', restored, payoutId, at);

    const incurred =
      this.#sum(movement => movement.kind === 'incurred' && movement.payoutId === payoutId) -
      this.#sum(movement => movement.kind === 'cancelled' && movement.payoutId === payoutId);
    const cancelled = Math.min(incurred, this.owed);
    if (cancelled > 0) this.#move('cancelled', cancelled, payoutId, at);

    if (restored > 0 || cancelled > 0) {
      this.record(
        HostDebtRestoredEvent.set({
          debtId: this._id.value,
          hostId: this.#hostId,
          currency: this.#currency,
          payoutId,
          restored: Math.max(restored, 0),
          cancelled: Math.max(cancelled, 0),
          owed: this.owed,
          at: at.toISOString(),
        }),
      );
    }
  }

  get hostId(): string {
    return this.#hostId;
  }

  get currency(): string {
    return this.#currency;
  }

  /** What the host owes now, in cents: what refunds after a payout made them owe, less what payouts deducted, never below zero. */
  get owed(): number {
    const up = this.#sum(movement => movement.kind === 'incurred' || movement.kind === 'restored');
    const down = this.#sum(movement => movement.kind === 'deducted' || movement.kind === 'cancelled');
    return Math.max(0, up - down);
  }

  get movements(): HostDebtMovement[] {
    return this.#movements.map(movement => ({ ...movement }));
  }

  toSnapshot(): HostDebtSnapshot {
    return {
      id: this._id.value,
      hostId: this.#hostId,
      currency: this.#currency,
      movements: this.movements,
      version: this.version,
    };
  }

  #sum(which: (movement: HostDebtMovement) => boolean): number {
    return this.#movements.filter(which).reduce((sum, movement) => sum + movement.amount, 0);
  }

  #move(
    kind: HostDebtMovementKind,
    amount: number,
    payoutId: string,
    at: Date,
    bookingId: string | null = null,
    refundId: string | null = null,
  ): HostDebtMovement {
    const movement = { id: Id.generate().value, kind, amount, bookingId, refundId, payoutId, at: at.toISOString() };
    this.#movements.push(movement);
    return movement;
  }
}

function isWholeCents(amount: unknown): amount is number {
  return typeof amount === 'number' && Number.isInteger(amount) && amount >= 0;
}
