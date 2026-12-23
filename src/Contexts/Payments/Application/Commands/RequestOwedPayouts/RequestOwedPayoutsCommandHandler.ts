import { CommandHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IPaymentProvider, ProviderPayout } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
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

/** What the provider was asked for one payout owed, before the transaction opened, and what it answered. */
type AskedPayout = {
  account: string;
  amount: number;
  currency: string;
  reference: string;
  answer: IResult<ProviderPayout>;
};

/** The payouts asked of the provider by this run, by the idempotency key each was asked under. */
type AskedPayouts = Map<string, AskedPayout>;

/**
 * Pays the hosts (ADR 37, ADR 38, ADR 49, ADR 88), in two steps of one transaction. First, the paid payments due on the day, of hosts whose
 * payout account is enabled and paid that weekday, are opened as payouts owed: a daily host's payment is one payout, a weekly host's
 * payments on its weekday are one payout per currency that lists them all. A payment disputed, or whose dispute was lost, is left out: its
 * payout is held (ADR 43). Then each payout owed is recorded as asked of the provider, to the host's account, under its key for this asking,
 * with its reference (the booking's id for a payout of one booking): the provider's answer, asked before the transaction (below), is
 * checked by the payout, and recorded in the transaction that opens the payouts. A refusal or a silence leaves the payout owed, and the
 * next run asks again; one payout's failure does not stop the others.
 * What the host owes Akoste in the payout's currency, for a refund made after an earlier payout, is deducted from the payout as it is
 * opened, never below zero, the rest carried over; a payout it takes whole moves no money and is not asked of the provider (ADR 161).
 * While payouts are paused (feature 100, ADR 98) it does nothing. The day and the moment of a request are Akoste's clock's, passed in from the wiring.
 *
 * The provider is asked before the transaction opens (ADR 205), so that the write lock never waits on it, and only for a payout that
 * is owed already: one a transaction opened and committed, whose amount, currency, account and key are fixed. `ask()` reads the pause
 * and the payouts owed, and asks for each of an enabled account; the transaction decides again on what it reads — the pause, the
 * payouts it opens, the payouts owed — and records an answer only for a payout still owed under the key it was asked under, for the
 * amount, the currency, the account and the reference asked. A payout this run opens is not asked by this run: it is owed, and the
 * next run, a tick later, asks for it before its own transaction. It is never asked before it is opened, because what it pays is
 * decided in the transaction (the payment as it stands, the host's debt, the one live payout per day: invariants I3 and I4 of
 * docs/concurrency/write-lock-invariants.md), and money moved on a guess the transaction then decides otherwise would be a payout
 * nothing records under a key whose next asking answers the wrong amount. A payout whose answer no longer fits, or a run that finds
 * payouts paused since it asked (I5), records nothing: the payout stays owed, and the next run after the resume asks again under the
 * same key, which gives the payout the provider already made, never a second one.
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

  /** Each payout owed, of an account that is enabled, asked of the provider under its key, outside any transaction; none while paused. */
  protected override async ask(): Promise<IResult<AskedPayouts>> {
    const asked: AskedPayouts = new Map();
    if ((await this.pauses.current()).paused) return Result.ok(asked);
    for (const payout of await this.payouts.findOwed(PAYOUT_BATCH)) {
      const account = await this.accounts.findByHost(payout.hostId);
      if (!account || account.status !== 'enabled') continue;

      const request = {
        account: payout.providerAccountId,
        amount: payout.amount,
        currency: payout.currency,
        reference: payout.reference,
        idempotencyKey: payout.idempotencyKey,
      };
      asked.set(request.idempotencyKey, { ...request, answer: await this.provider.payout(request) });
    }
    return Result.ok(asked);
  }

  async execute(event: RequestOwedPayoutsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    // While payouts are paused nothing is opened and nothing is asked of the provider (feature 100). The pause is read in the sweep's
    // own transaction, under the pause's lock (ADR 217): a pause answered before this read is seen here, and one that comes after
    // waits for this run to end. What came due meanwhile is found again by the next run after the resume.
    if ((await this.pauses.current()).paused) return Result.ok({ requested: 0, paused: true });

    const now = this.clock();
    const day = now.toISOString().slice(0, 10);
    const opened = await this.open(day, now, context);
    if (opened.isFailure()) return opened;

    const answers = await this.answerOf<AskedPayouts>(event, context);
    if (answers.isFailure()) return answers;

    let requested = 0;
    for (const payout of await this.payouts.findOwed(PAYOUT_BATCH)) {
      const account = await this.accounts.findByHost(payout.hostId);
      if (!account || account.status !== 'enabled') continue;

      // Only the answer to this very payout, as it stands now, is recorded: a payout opened by this run, or one asked about another
      // key, amount, currency, account or reference, waits for the next run.
      const asked = answers.data.get(payout.idempotencyKey);
      if (
        !asked ||
        asked.account !== payout.providerAccountId ||
        asked.amount !== payout.amount ||
        asked.currency !== payout.currency ||
        asked.reference !== payout.reference
      ) {
        continue;
      }
      if (asked.answer.isFailure()) continue;

      const pending = payout.requestPayout(asked.answer.data, now);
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
