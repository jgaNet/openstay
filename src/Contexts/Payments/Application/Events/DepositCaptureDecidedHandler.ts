import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DepositCaptureDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { releaseAtProvider, payCapturedToHost } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { Deposit } from '@Contexts/Payments/Domain/Deposit/Deposit';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/**
 * The anti-corruption reaction to Support's decision on a host's damage claim (the event-venues storm): the amount decided is taken from
 * the deposit at the provider, never more than was held, and paid to the host with their next payout; nothing decided lets all of it go.
 * A deposit no longer held for that claim is nothing to do; the same decision heard twice takes once. A provider's silence fails the
 * reaction, which is delivered again. It runs in a transaction of its own.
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

  async execute(event: DepositCaptureDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { claimId, bookingId, amount } = event.payload;
    const deposit = await this.deposits.findByBooking(bookingId);
    if (!deposit || deposit.status !== 'held' || deposit.claimId !== claimId || !deposit.holdId) return Result.ok();
    const at = this.clock();

    const taken = Math.max(0, Math.min(Math.trunc(amount), deposit.amount));
    if (taken === 0) {
      const released = await releaseAtProvider(deposit, this.provider);
      if (released.isFailure()) return released;
      const letGo = deposit.letGoOfHold(at);
      if (letGo.isFailure()) return letGo;
    } else {
      const captured = await this.provider.captureDeposit({
        hold: deposit.holdId,
        amount: taken,
        currency: deposit.currency,
        idempotencyKey: `${Deposit.referenceOf(bookingId)}:capture:${claimId}`,
      });
      if (captured.isFailure()) return captured;
      const settled = deposit.settleDamage(claimId, taken, at);
      if (settled.isFailure()) return settled;
      await payCapturedToHost(deposit, this.accounts, this.provider, at);
    }

    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    publishDomainEvents(deposit, context);
    return Result.ok();
  }
}
