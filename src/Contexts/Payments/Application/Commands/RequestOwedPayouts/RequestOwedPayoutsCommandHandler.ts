import { CommandHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IHostDebtRepository } from '@Contexts/Payments/Domain/HostDebt/Ports/IHostDebtRepository';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';
import { IPayoutPauseRepository } from '@Contexts/Payments/Domain/PayoutPause/Ports/IPayoutPauseRepository';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';
import { weekdayOf } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';

import { RequestOwedPayoutsCommandEvent } from './RequestOwedPayoutsCommandEvent';

/** At most this many payouts are opened, and this many asked of the provider, by one run (ADR 37). */
export const PAYOUT_BATCH = 20;

/**
 * Pays the hosts (ADR 37, ADR 38, ADR 49, ADR 88), in two steps of one transaction. First, the paid payments due on the day, of hosts whose
 * payout account is enabled and paid that weekday, are opened as payouts owed: a daily host's payment is one payout, a weekly host's
 * payments on its weekday are one payout per currency that lists them all. A payment disputed, or whose dispute was lost, is left out: its
 * payout is held (ADR 43). Then each payout owed is asked of the provider, to the host's account, under its key for this asking, with its
 * reference (the booking's id for a payout of one booking): the provider's answer is checked by the payout, and recorded in the same
 * transaction. A refusal or a silence leaves the payout owed, and the next run asks again; one payout's failure does not stop the others.
 * What the host owes Akoste in the payout's currency, for a refund made after an earlier payout, is deducted from the payout as it is
 * opened, never below zero, the rest carried over; a payout it takes whole moves no money and is not asked of the provider (ADR 161).
 * While payouts are paused (feature 100, ADR 98) it does nothing. The day and the moment of a request are Akoste's clock's, passed in from the wiring.
 */
export class RequestOwedPayoutsCommandHandler extends CommandHandler<RequestOwedPayoutsCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly payouts: IPayoutRepository,
    private readonly accounts: IPayoutAccountRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
    private readonly pauses: IPayoutPauseRepository,
    private readonly debts: IHostDebtRepository,
  ) {
    super();
  }

  async execute(_event: RequestOwedPayoutsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    // While payouts are paused nothing is opened and nothing is asked of the provider (feature 100). The pause is read in the sweep's
    // own transaction, which holds the database's write lock: a pause answered before this read is seen here, and one that comes after
    // waits for this run to end. What came due meanwhile is found again by the next run after the resume.
    if ((await this.pauses.current()).paused) return Result.ok({ requested: 0, paused: true });

    const now = this.clock();
    const day = now.toISOString().slice(0, 10);
    const opened = await this.open(day, now, context);
    if (opened.isFailure()) return opened;

    let requested = 0;
    for (const payout of await this.payouts.findOwed(PAYOUT_BATCH)) {
      const account = await this.accounts.findByHost(payout.hostId);
      if (!account || account.status !== 'enabled') continue;

      const asked = await this.provider.payout({
        account: payout.providerAccountId,
        amount: payout.amount,
        currency: payout.currency,
        reference: payout.reference,
        idempotencyKey: payout.idempotencyKey,
      });
      if (asked.isFailure()) continue;

      const pending = payout.requestPayout(asked.data, now);
      if (pending.isFailure()) continue;

      const saved = await this.payouts.save(payout);
      if (saved.isFailure()) continue;

      publishDomainEvents(payout, context);
      requested += 1;
    }
    return Result.ok({ requested });
  }

  /**
   * Opens the payouts due on `day`, at most `PAYOUT_BATCH` of them. A daily host's paid payment is opened as a payout of its own. A weekly
   * host's payments are opened as one payout per currency, and a currency's payout is opened only while none of that host's payouts in
   * that currency is live on the day: what becomes payable later waits for the next weekday rather than making a second payout the same
   * day (ADR 49). Another currency's live payout holds nothing back (ADR 88).
   */
  private async open(day: string, now: Date, context: ExecutionContext): Promise<IResult<undefined>> {
    const byHost = new Map<string, Payment[]>();
    for (const payment of await this.payments.findPayableToHosts(day, weekdayOf(day))) {
      if (payment.hostId === null) continue;
      byHost.set(payment.hostId, [...(byHost.get(payment.hostId) ?? []), payment]);
    }

    let opened = 0;
    for (const [hostId, payments] of byHost) {
      const account = await this.accounts.findByHost(hostId);
      if (!account || account.status !== 'enabled') continue;

      const weekly = account.schedule === 'weekly';
      const liveToday = weekly
        ? (await this.payouts.findByHostOn(hostId, day)).filter(payout => payout.status !== 'failed')
        : [];

      // A weekly payout pays the host's bookings of one currency: one payout per currency, never two mixed (ADR 86).
      const groups = weekly ? byCurrency(payments) : payments.map(payment => [payment]);
      for (const group of groups) {
        if (opened >= PAYOUT_BATCH) return Result.ok();

        const currency = group[0]?.currency ?? 'EUR';
        // A weekly host has one payout per currency on its weekday: while one is live that day, what became payable waits for the next.
        if (liveToday.some(payout => payout.currency === currency)) continue;

        const bookings = group
          .map(payment => ({ bookingId: payment.bookingId, amount: payment.hostPayoutOn(day) }))
          .filter(booking => booking.amount > 0);
        if (bookings.length === 0) continue;

        const reference = Payout.referenceFor(
          hostId,
          day,
          bookings.map(booking => booking.bookingId),
          currency,
        );
        const asked = await this.payouts.findByReference(reference);
        if (asked.some(payout => payout.status !== 'failed')) continue;

        // A failed payout gives way to the next one under the next key, which is the count of the reference's payouts plus one (ADR 38).
        const owed = Payout.owe({
          hostId,
          providerAccountId: account.providerAccountId,
          owedOn: day,
          bookings,
          attempt: asked.length + 1,
          currency,
        });
        if (owed.isFailure()) continue;
        const payout = owed.data;

        // What the host owes in the currency is deducted from the payout, never below zero; the rest waits for the next (ADR 161).
        const debt = await this.debts.findByHost(hostId, currency);
        const taken = debt ? debt.deduct(payout.id, payout.grossAmount, now) : Result.ok(0);
        if (taken.isFailure()) continue;
        if (payout.deductDebt(taken.data, now).isFailure()) continue;

        // A booking that has a live payout already is refused by storage: at most one payout is live for it, whatever the sweep finds.
        const saved = await this.payouts.save(payout);
        if (saved.isFailure()) continue;
        opened += 1;
        publishDomainEvents(payout, context);

        // The debt is saved with the payout that deducted it, or the whole run is decided again: never one without the other.
        if (debt && taken.data > 0) {
          const kept = await this.debts.save(debt);
          if (kept.isFailure()) return kept;
          publishDomainEvents(debt, context);
        }
      }
    }
    return Result.ok();
  }
}

/** The payments grouped by their currency, in the order of the currency's code: each group is one payout (ADR 86). */
function byCurrency(payments: Payment[]): Payment[][] {
  const groups = new Map<string, Payment[]>();
  for (const payment of payments) groups.set(payment.currency, [...(groups.get(payment.currency) ?? []), payment]);
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, group]) => group);
}
