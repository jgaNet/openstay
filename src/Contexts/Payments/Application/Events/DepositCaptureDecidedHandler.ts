import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { DepositCaptureDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import {
  PayoutAsked,
  ReleaseAsked,
  askPayout,
  askRelease,
  paidAsAsked,
  releaseAsAsked,
} from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { Deposit } from '@Contexts/Payments/Domain/Deposit/Deposit';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/** What the reaction asked the provider before its transaction: the hold let go of, or the amount taken from it and paid to the host. */
type Asked =
  | { kind: 'release'; release: ReleaseAsked }
  | { kind: 'capture'; hold: string; taken: number; captured: IResult<unknown>; payout: PayoutAsked | null };

/**
 * The anti-corruption reaction to Support's decision on a host's damage claim (the event-venues storm): the amount decided is taken from
 * the deposit at the provider, never more than was held, and paid to the host with their next payout; nothing decided lets all of it go.
 * A deposit no longer held for that claim is nothing to do; the same decision heard twice takes once. A provider's silence fails the
 * reaction, which is delivered again. It runs in a transaction of its own.
 *
 * The provider is asked — the release, or the capture and then the payout — before that transaction opens (ADR 205); the transaction
 * reads the deposit again and applies the answer only when it is still held for that claim, by the hold the provider was asked about. A
 * deposit no longer held for the claim is nothing to do, as before; one held by another hold, or held for the claim only since, is a
 * conflict: the fact is tried again from the outbox and the provider asked about the deposit as it is then, under the same keys.
 */
export class DepositCaptureDecidedHandler extends EventHandler<DepositCaptureDecidedIntegrationEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly accounts: IPayoutAccountRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** The amount the decision takes from a deposit: never more than was held. */
  static #taken(deposit: Deposit, amount: number): number {
    return Math.max(0, Math.min(Math.trunc(amount), deposit.amount));
  }

  /** Whether the deposit is held for the claim decided, by a hold of the provider. */
  static #heldFor(deposit: Deposit | null, claimId: string): deposit is Deposit {
    return !!deposit && deposit.status === 'held' && deposit.claimId === claimId && !!deposit.holdId;
  }

  /** What the decision asks of the provider for the deposit held for its claim; null when none is, and nothing was asked. */
  protected override async ask(event: DepositCaptureDecidedIntegrationEvent): Promise<IResult<Asked | null>> {
    const { claimId, bookingId, amount } = event.payload;
    const deposit = await this.deposits.findByBooking(bookingId);
    if (!DepositCaptureDecidedHandler.#heldFor(deposit, claimId)) return Result.ok(null);

    const taken = DepositCaptureDecidedHandler.#taken(deposit, amount);
    if (taken === 0) return Result.ok({ kind: 'release', release: await askRelease(deposit, this.provider) });
    const hold = deposit.holdId as string;
    const captured = await this.provider.captureDeposit({
      hold,
      amount: taken,
      currency: deposit.currency,
      idempotencyKey: `${Deposit.referenceOf(bookingId)}:capture:${claimId}`,
    });
    // What was taken is owed to the host from the moment it was taken: their payout is asked only once the provider took it.
    const payout = captured.isSuccess()
      ? await askPayout(
          { bookingId, hostId: deposit.hostId, amount: taken, currency: deposit.currency },
          this.accounts,
          this.provider,
        )
      : null;
    return Result.ok({ kind: 'capture', hold, taken, captured, payout });
  }

  async execute(event: DepositCaptureDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { claimId, bookingId, amount } = event.payload;
    const deposit = await this.deposits.findByBooking(bookingId);
    if (!DepositCaptureDecidedHandler.#heldFor(deposit, claimId)) return Result.ok();
    const at = this.clock();

    const answer = await this.answerOf<Asked | null>(event, context);
    if (answer.isFailure()) return answer;
    const asked = answer.data;
    const taken = DepositCaptureDecidedHandler.#taken(deposit, amount);
    const conflict = Result.fail(
      new ConcurrencyConflictException('Payments', 'The deposit changed while the provider was asked', { bookingId }),
    );
    if (taken === 0) {
      const released = asked?.kind === 'release' ? releaseAsAsked(deposit, asked.release) : null;
      if (!released) return conflict;
      if (released.isFailure()) return released;
      const letGo = deposit.letGoOfHold(at);
      if (letGo.isFailure()) return letGo;
    } else {
      if (asked?.kind !== 'capture' || asked.hold !== deposit.holdId || asked.taken !== taken) return conflict;
      if (asked.captured.isFailure()) return asked.captured;
      const settled = deposit.settleDamage(claimId, taken, at);
      if (settled.isFailure()) return settled;
      paidAsAsked(deposit, asked.payout, at);
    }

    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    publishDomainEvents(deposit, context);
    return Result.ok();
  }
}
