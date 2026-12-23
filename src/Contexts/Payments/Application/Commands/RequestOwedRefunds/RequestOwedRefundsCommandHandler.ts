import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider, ProviderRefund } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { RequestOwedRefundsCommandEvent } from './RequestOwedRefundsCommandEvent';

/** At most this many payments are asked of the provider by one run; the rest are taken by the next run. */
export const REFUND_BATCH = 20;

/** What the provider was asked for one refund, before the transaction opened, and what it answered. */
type AskedRefund = { payment: string; amount: number; answer: IResult<ProviderRefund> };

/** The refunds asked of the provider by this run, by the idempotency key each was asked under. */
type AskedRefunds = Map<string, AskedRefund>;

/**
 * Asks the provider to refund each refund owed, the amount each one owes, for every payment that owes any (ADR 34, ADR 35, ADR 36).
 * The provider is asked under the refund's key for this asking, with the booking as the reference. A refusal, a silence or an answer
 * that is not the refund asked for leaves that refund owed, and the next run asks again; one refund's failure does not stop the
 * others.
 *
 * The provider is asked before the transaction opens (ADR 205), so that the write lock never waits on it: `ask()` reads the owed
 * refunds, the same batch the run then records, and asks for each. The transaction reads them again and records an answer only for
 * a refund that is still owed under the key it was asked under, for the amount asked, of the payment asked about: one that changed
 * meanwhile — made, failed and owed again under a new key, given another amount — is left owed, and the next run asks again. Asking
 * again is safe: the provider gives the first refund again for a key it was already asked under, never a second one.
 */
export class RequestOwedRefundsCommandHandler extends CommandHandler<RequestOwedRefundsCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  /** Each refund owed, asked of the provider under its key, outside any transaction. */
  protected override async ask(): Promise<IResult<AskedRefunds>> {
    const asked: AskedRefunds = new Map();
    for (const payment of await this.payments.findOwedRefunds(REFUND_BATCH)) {
      const providerPaymentId = payment.providerPaymentId;
      if (providerPaymentId === null) continue;
      for (const refund of payment.owedRefunds) {
        const idempotencyKey = payment.refundIdempotencyKey(refund);
        const answer = await this.provider.refund({
          payment: providerPaymentId,
          amount: refund.amount,
          currency: payment.currency,
          reference: payment.bookingId,
          idempotencyKey,
        });
        asked.set(idempotencyKey, { payment: providerPaymentId, amount: refund.amount, answer });
      }
    }
    return Result.ok(asked);
  }

  async execute(event: RequestOwedRefundsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const answers = await this.answerOf<AskedRefunds>(event, context);
    if (answers.isFailure()) return answers;

    const owed = await this.payments.findOwedRefunds(REFUND_BATCH);

    let requested = 0;
    for (const payment of owed) {
      if (payment.providerPaymentId === null) continue;

      let askedHere = 0;
      for (const refund of payment.owedRefunds) {
        // Only the answer to this very refund, as it stands now, is recorded: one asked about another key, amount or payment is
        // stale, and the refund waits for the next run.
        const asked = answers.data.get(payment.refundIdempotencyKey(refund));
        if (!asked || asked.amount !== refund.amount || asked.payment !== payment.providerPaymentId) continue;
        if (asked.answer.isFailure()) continue;

        const pending = payment.requestRefund(refund.id, asked.answer.data);
        if (pending.isFailure()) continue;
        askedHere += 1;
      }
      if (askedHere === 0) continue;

      const saved = await this.payments.save(payment);
      if (saved.isFailure()) continue;
      requested += askedHere;
    }
    return Result.ok({ requested });
  }
}
