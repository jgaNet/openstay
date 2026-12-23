import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider, ProviderDepositHold } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';
import { Deposit } from '@Contexts/Payments/Domain/Deposit/Deposit';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/*
 * What a deposit asks of the provider, in two halves (ADR 205): the asking, before the handler's transaction opens, on the deposit as
 * it was read then; the deciding, in the transaction, on the deposit as it is read again there. An answer is only ever handed to a
 * deposit still in the state it was asked about, under the same key and for the same amount: one that moved meanwhile was asked about
 * something it no longer is, and the handler decides on what it is now.
 */

/** A hold asked of the provider for a deposit, before the transaction that settles it: the asking it was, and what the provider said. */
export interface HoldAsked {
  bookingId: string;
  /** The asking's idempotency key: the deposit's next one when it was asked. */
  key: string;
  amount: number;
  answer: IResult<ProviderDepositHold>;
}

/**
 * Asks the provider to hold the deposit on the card the traveller verified, and answers what it said, for the deciding half to hand to
 * the deposit (the event-venues storm). A traveller with no verified card is a hold that failed, said as such, without asking; a
 * provider's silence is a failed answer, for the caller to leave the deposit for the next run.
 */
export async function askHold(
  deposit: Deposit,
  checks: ICardCheckRepository,
  provider: IPaymentProvider,
): Promise<HoldAsked> {
  const asked = { bookingId: deposit.bookingId, key: deposit.nextHoldKey, amount: deposit.amount };
  const check = await checks.findByAccount(deposit.travellerId);
  if (!check || check.status !== 'verified') {
    const failed = {
      id: '',
      amount: deposit.amount,
      currency: deposit.currency,
      reference: '',
      status: 'failed',
      reason: 'no verified card',
    };
    return { ...asked, answer: Result.ok(failed) };
  }
  const answer = await provider.holdDeposit({
    cardCheck: check.toSnapshot().providerId,
    amount: deposit.amount,
    currency: deposit.currency,
    reference: Deposit.referenceOf(deposit.bookingId),
    idempotencyKey: asked.key,
  });
  return { ...asked, answer: answer.isFailure() ? Result.fail(answer.error) : Result.ok(answer.data) };
}

/**
 * The provider's answer to the hold asked, for the deposit as it is read now: the answer when the deposit still waits for a hold (asked,
 * or failed and asked again) under the key and for the amount it was asked with; null when nothing was asked for it or it moved since —
 * another asking settled it, it was let go of or waived — and the answer is no longer its own.
 */
export function holdAsAsked(deposit: Deposit, asked: HoldAsked | undefined): IResult<ProviderDepositHold> | null {
  if (!asked) return null;
  const waiting = deposit.status === 'requested' || deposit.status === 'hold-failed';
  if (!waiting || asked.key !== deposit.nextHoldKey || asked.amount !== deposit.amount) return null;
  return asked.answer;
}

/**
 * Releases at the provider a hold it made for an asking whose deposit no longer waits for it: let go of, waived or settled by another
 * asking while the provider was asked. Nobody else would release it, and the traveller's card would stay held until the provider's hold
 * ends. Only a race reaches it, so it is asked in the transaction, as ADR 202 does for a payment that changed meanwhile.
 */
export async function releaseUnowned(
  deposit: Deposit | null,
  asked: HoldAsked,
  provider: IPaymentProvider,
): Promise<void> {
  if (asked.answer.isFailure()) return;
  const made = asked.answer.data;
  if (made.status !== 'held' || !made.id) return;
  if (deposit && holdAsAsked(deposit, asked)) return;
  if (deposit?.status === 'held' && deposit.holdId === made.id) return;
  await provider.releaseDeposit({
    hold: made.id,
    idempotencyKey: `${Deposit.referenceOf(asked.bookingId)}:release:${asked.key}`,
  });
}

/** A release asked of the provider for a deposit, before the transaction that lets go of it: the hold it released, if any, and the answer. */
export interface ReleaseAsked {
  bookingId: string;
  /** The provider's hold that was released; null when the deposit was not held, and nothing was asked. */
  hold: string | null;
  answer: IResult<undefined>;
}

/** The provider's hold a release lets go of: the deposit's while it holds one, none otherwise. */
function holdToRelease(deposit: Deposit): string | null {
  return deposit.status === 'held' && deposit.holdId ? deposit.holdId : null;
}

/**
 * Releases the deposit at the provider when the provider holds it (the event-venues storm), for the deciding half to let go of it on the
 * deposit, which records it. A deposit asked and never held has nothing to release at the provider, and nothing is asked. A provider's
 * silence is a failed answer, and the caller then changes nothing.
 */
export async function askRelease(deposit: Deposit, provider: IPaymentProvider): Promise<ReleaseAsked> {
  const hold = holdToRelease(deposit);
  if (!hold) return { bookingId: deposit.bookingId, hold, answer: Result.ok(undefined) };
  const released = await provider.releaseDeposit({
    hold,
    idempotencyKey: `${Deposit.referenceOf(deposit.bookingId)}:release`,
  });
  const answer: IResult<undefined> = released.isFailure() ? Result.fail(released.error) : Result.ok(undefined);
  return { bookingId: deposit.bookingId, hold, answer };
}

/**
 * The provider's answer to the release asked, for the deposit as it is read now: the answer when the hold it would release now is the one
 * released — none then and none now included —; null when nothing was asked for it, or when it was held, or held by another hold, since,
 * and letting go of it now would leave a hold at the provider that nobody released.
 */
export function releaseAsAsked(deposit: Deposit, asked: ReleaseAsked | undefined): IResult<undefined> | null {
  if (!asked || asked.hold !== holdToRelease(deposit)) return null;
  return asked.answer;
}

/**
 * Whether the provider released the hold the deposit still holds, though the deposit is no longer due to be let go of: a damage was
 * declared against it while the release was asked. The provider holds nothing for it any more, so it is let go of all the same: what
 * storage says is what the provider holds, and a damage decided later takes nothing, rather than failing at a hold that is gone.
 */
export function releasedMeanwhile(deposit: Deposit | null, asked: ReleaseAsked): boolean {
  return Boolean(deposit && asked.hold && asked.answer.isSuccess() && holdToRelease(deposit) === asked.hold);
}

/** What is owed to a host from a deposit, as a payout asks it. */
export interface Owed {
  bookingId: string;
  hostId: string;
  amount: number;
  currency: string;
}

/** A payout asked of the provider for what a deposit owes its host, before the transaction that notes it paid. */
export interface PayoutAsked {
  bookingId: string;
  amount: number;
  /** Whether the provider made the transfer. */
  paid: boolean;
}

/**
 * Pays what was taken from a deposit to its host's payout account, once it is enabled (the event-venues storm): the provider's transfer,
 * under the deposit's reference, joins the host's next payout to their bank. An account not enabled asks nothing (null); a provider's
 * silence is a payout not paid. Either leaves it owed for the next run.
 */
export async function askPayout(
  owed: Owed,
  accounts: IPayoutAccountRepository,
  provider: IPaymentProvider,
): Promise<PayoutAsked | null> {
  const account = await accounts.findByHost(owed.hostId);
  if (!account || account.status !== 'enabled') return null;
  const paid = await provider.payout({
    account: account.providerAccountId,
    amount: owed.amount,
    currency: owed.currency,
    reference: Deposit.referenceOf(owed.bookingId),
    idempotencyKey: `${Deposit.referenceOf(owed.bookingId)}:payout`,
  });
  return { bookingId: owed.bookingId, amount: owed.amount, paid: paid.isSuccess() };
}

/** What a deposit owes its host now, for a payout to ask; null when it owes nothing. */
export function owedOf(deposit: Deposit): Owed | null {
  if (!deposit.owedToHost) return null;
  return {
    bookingId: deposit.bookingId,
    hostId: deposit.hostId,
    amount: deposit.captured as number,
    currency: deposit.currency,
  };
}

/**
 * Notes on the deposit, as it is read now, the payout the provider made at `at`: only for a deposit that still owes its host the amount
 * that was paid. One that owes nothing any more, or another amount, is left as it is.
 */
export function paidAsAsked(deposit: Deposit, asked: PayoutAsked | null | undefined, at: Date): void {
  if (!asked?.paid || owedOf(deposit)?.amount !== asked.amount) return;
  deposit.markPaidOut(at);
}
