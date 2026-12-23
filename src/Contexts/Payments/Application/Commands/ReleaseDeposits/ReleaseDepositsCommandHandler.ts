import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import {
  PayoutAsked,
  ReleaseAsked,
  askPayout,
  askRelease,
  owedOf,
  paidAsAsked,
  releaseAsAsked,
  releasedMeanwhile,
} from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

import { ReleaseDepositsCommandEvent } from './ReleaseDepositsCommandEvent';

/** At most this many deposits are let go of, and as many paid to their hosts, by one run. */
export const RELEASE_BATCH = 20;

/** What the sweep asked the provider before its transaction: the releases and the payouts, by booking. */
interface Asked {
  releases: Map<string, ReleaseAsked>;
  payouts: Map<string, PayoutAsked | null>;
}

/**
 * Lets go of the deposits held whose day has come — three days after the event when no damage was declared, or when the provider's hold
 * ends with a damage still undecided — at the provider first, then on the deposit, which records it (the event-venues storm). It also pays
 * each host what a decided damage took and is still owed, once their payout account is enabled. A provider's silence leaves a deposit for
 * the next run; one deposit's silence does not stop the others.
 *
 * The provider is asked for the batch before the sweep's transaction opens (ADR 205); the transaction reads the batches again and applies
 * each answer only to a deposit still as it was asked about: still held by the hold released, still owed the amount paid. One that moved in
 * between is decided on what it is now, and left for the next run, which asks again if it is still due: a sweep runs again anyway.
 */
export class ReleaseDepositsCommandHandler extends CommandHandler<ReleaseDepositsCommandEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly accounts: IPayoutAccountRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** The releases asked for the deposits due today, and the payouts asked for what deposits owe their hosts. */
  protected override async ask(): Promise<IResult<Asked>> {
    const today = dayOf(this.clock());
    const releases = new Map<string, ReleaseAsked>();
    for (const deposit of await this.deposits.findDueToRelease(today, RELEASE_BATCH)) {
      if (!deposit.dueToRelease(today)) continue;
      releases.set(deposit.bookingId, await askRelease(deposit, this.provider));
    }
    const payouts = new Map<string, PayoutAsked | null>();
    for (const deposit of await this.deposits.findOwedToHost(RELEASE_BATCH)) {
      const owed = owedOf(deposit);
      if (owed) payouts.set(deposit.bookingId, await askPayout(owed, this.accounts, this.provider));
    }
    return Result.ok({ releases, payouts });
  }

  async execute(event: ReleaseDepositsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const asked = await this.answerOf<Asked>(event, context);
    if (asked.isFailure()) return asked;
    const at = this.clock();
    let released = 0;
    const seen = new Set<string>();
    for (const deposit of await this.deposits.findDueToRelease(dayOf(at), RELEASE_BATCH)) {
      seen.add(deposit.bookingId);
      if (!deposit.dueToRelease(dayOf(at))) continue;
      const atProvider = releaseAsAsked(deposit, asked.data.releases.get(deposit.bookingId));
      if (!atProvider || atProvider.isFailure()) continue;
      const letGo = deposit.letGoOfHold(at);
      if (letGo.isFailure()) continue;
      const saved = await this.deposits.save(deposit);
      if (saved.isFailure()) continue;
      this.publishDomainEvents(deposit, context);
      released += 1;
    }

    // A hold the provider released while a damage was declared against its deposit is gone all the same: the deposit is let go of.
    for (const [bookingId, release] of asked.data.releases) {
      if (seen.has(bookingId)) continue;
      const deposit = await this.deposits.findByBooking(bookingId);
      if (!deposit || !releasedMeanwhile(deposit, release)) continue;
      if (deposit.letGoOfHold(at).isFailure()) continue;
      if ((await this.deposits.save(deposit)).isFailure()) continue;
      this.publishDomainEvents(deposit, context);
      released += 1;
    }

    let paid = 0;
    for (const deposit of await this.deposits.findOwedToHost(RELEASE_BATCH)) {
      paidAsAsked(deposit, asked.data.payouts.get(deposit.bookingId), at);
      if (deposit.owedToHost) continue;
      const saved = await this.deposits.save(deposit);
      if (saved.isSuccess()) paid += 1;
    }
    return Result.ok({ released, paid });
  }
}
