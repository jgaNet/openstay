import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider, ProviderDepositHold } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';
import { Deposit } from '@Contexts/Payments/Domain/Deposit/Deposit';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/**
 * Asks the provider to hold the deposit on the card the traveller verified, and answers what it said, for the caller to hand to the
 * deposit (the event-venues storm). A traveller with no verified card is a hold that failed, said as such; a provider's silence is a
 * failed Result for the caller to leave for the next run.
 */
export async function holdAtProvider(
  deposit: Deposit,
  checks: ICardCheckRepository,
  provider: IPaymentProvider,
): Promise<IResult<ProviderDepositHold>> {
  const check = await checks.findByAccount(deposit.travellerId);
  if (!check || check.status !== 'verified') {
    return Result.ok({
      id: '',
      amount: deposit.amount,
      currency: deposit.currency,
      reference: '',
      status: 'failed',
      reason: 'no verified card',
    });
  }
  const answer = await provider.holdDeposit({
    cardCheck: check.toSnapshot().providerId,
    amount: deposit.amount,
    currency: deposit.currency,
    reference: Deposit.referenceOf(deposit.bookingId),
    idempotencyKey: deposit.nextHoldKey,
  });
  if (answer.isFailure()) return Result.fail(answer.error);
  return Result.ok(answer.data);
}

/**
 * Pays what was taken from a deposit to its host's payout account, once it is enabled (the event-venues storm): the provider's transfer,
 * under the deposit's reference, joins the host's next payout to their bank. An account not enabled, or a provider's silence, leaves it
 * owed for the next run.
 */
export async function payCapturedToHost(
  deposit: Deposit,
  accounts: IPayoutAccountRepository,
  provider: IPaymentProvider,
  at: Date,
): Promise<void> {
  if (!deposit.owedToHost) return;
  const account = await accounts.findByHost(deposit.hostId);
  if (!account || account.status !== 'enabled') return;
  const paid = await provider.payout({
    account: account.providerAccountId,
    amount: deposit.captured as number,
    currency: deposit.currency,
    reference: Deposit.referenceOf(deposit.bookingId),
    idempotencyKey: `${Deposit.referenceOf(deposit.bookingId)}:payout`,
  });
  if (paid.isSuccess()) deposit.markPaidOut(at);
}

/**
 * Releases the deposit at the provider when the provider holds it (the event-venues storm), for the caller to let go of it on the
 * deposit, which records it. A deposit asked and never held has nothing to release at the provider. A provider's silence is a failed
 * Result, and the caller then changes nothing.
 */
export async function releaseAtProvider(deposit: Deposit, provider: IPaymentProvider): Promise<IResult<undefined>> {
  if (deposit.status === 'held' && deposit.holdId) {
    const released = await provider.releaseDeposit({
      hold: deposit.holdId,
      idempotencyKey: `${Deposit.referenceOf(deposit.bookingId)}:release`,
    });
    if (released.isFailure()) return Result.fail(released.error);
  }
  return Result.ok(undefined);
}
