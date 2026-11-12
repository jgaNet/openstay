import { CommandHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';
import { weekdayOf } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';

import { RequestOwedPayoutsCommandEvent } from './RequestOwedPayoutsCommandEvent';

/** At most this many payouts are opened, and this many asked of the provider, by one run (ADR 37). */
export const PAYOUT_BATCH = 20;

/**
 * Pays the hosts (ADR 37, ADR 38, ADR 49), in two steps of one transaction. First, the paid payments due on the day, of hosts whose
 * payout account is enabled and paid that weekday, are opened as payouts owed: a daily host's payment is one payout, a weekly host's
 * payments on its weekday are one payout that lists them all. A payment disputed, or whose dispute was lost, is left out: its payout is
 * held (ADR 43). Then each payout owed is asked of the provider, to the host's account, under its key for this asking, with its reference
 * (the booking's id for a payout of one booking): the provider's answer is checked by the payout, and recorded in the same transaction.
 * A refusal or a silence leaves the payout owed, and the next run asks again; one payout's failure does not stop the others.
 */
export class RequestOwedPayoutsCommandHandler extends CommandHandler<RequestOwedPayoutsCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly payouts: IPayoutRepository,
    private readonly accounts: IPayoutAccountRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(_event: RequestOwedPayoutsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const day = new Date().toISOString().slice(0, 10);
    await this.open(day);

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

      const pending = payout.requestPayout(asked.data);
      if (pending.isFailure()) continue;

      const saved = await this.payouts.save(payout);
      if (saved.isFailure()) continue;

      publishDomainEvents(payout, context);
      requested += 1;
    }
    return Result.ok({ requested });
  }

  /**
   * Opens the payouts due on `day`, at most `PAYOUT_BATCH` of them. A daily host's paid payment is opened as a payout of its own; a weekly
   * host's payments are opened together, as one payout, and only while none of that host's payouts is live on the day: what becomes
   * payable later waits for the next weekday rather than making a second payout the same day (ADR 49).
   */
  private async open(day: string): Promise<void> {
    const byHost = new Map<string, Payment[]>();
    for (const payment of await this.payments.findPayableToHosts(day, weekdayOf(day))) {
      if (payment.hostId === null) continue;
      byHost.set(payment.hostId, [...(byHost.get(payment.hostId) ?? []), payment]);
    }

    let opened = 0;
    for (const [hostId, payments] of byHost) {
      const account = await this.accounts.findByHost(hostId);
      if (!account || account.status !== 'enabled') continue;
      // A weekly host has one payout on its weekday: while one of its payouts is live that day, what became payable waits for the next.
      if (
        account.schedule === 'weekly' &&
        (await this.payouts.findByHostOn(hostId, day)).some(p => p.status !== 'failed')
      ) {
        continue;
      }

      // A weekly payout pays the host's bookings of one currency: one payout per currency, never two mixed (ADR 86).
      const groups = account.schedule === 'weekly' ? byCurrency(payments) : payments.map(payment => [payment]);
      for (const group of groups) {
        if (opened >= PAYOUT_BATCH) return;

        const bookings = group
          .map(payment => ({ bookingId: payment.bookingId, amount: payment.hostPayoutOn(day) }))
          .filter(booking => booking.amount > 0);
        if (bookings.length === 0) continue;

        const reference = Payout.referenceFor(
          hostId,
          day,
          bookings.map(booking => booking.bookingId),
          group[0]?.currency ?? 'EUR',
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
          currency: group[0]?.currency ?? 'EUR',
        });
        if (owed.isFailure()) continue;

        // A booking that has a live payout already is refused by storage: at most one payout is live for it, whatever the sweep finds.
        const saved = await this.payouts.save(owed.data);
        if (saved.isSuccess()) opened += 1;
      }
    }
  }
}

/** The payments grouped by their currency, in the order of the currency's code: each group is one payout (ADR 86). */
function byCurrency(payments: Payment[]): Payment[][] {
  const groups = new Map<string, Payment[]>();
  for (const payment of payments) groups.set(payment.currency, [...(groups.get(payment.currency) ?? []), payment]);
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, group]) => group);
}
