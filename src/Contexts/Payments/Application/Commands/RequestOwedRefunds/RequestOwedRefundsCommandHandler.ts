import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { RequestOwedRefundsCommandEvent } from './RequestOwedRefundsCommandEvent';

/** At most this many payments are asked of the provider by one run; the rest are taken by the next run. */
export const REFUND_BATCH = 20;

/**
 * Asks the provider to refund each refund owed, the amount each one owes, for every payment that owes any (ADR 34, ADR 35, ADR 36).
 * The provider is asked under the refund's key for this asking, with the booking as the reference. A refusal, a silence or an answer
 * that is not the refund asked for leaves that refund owed, and the next run asks again; one refund's failure does not stop the
 * others. The provider's answers are recorded in the transaction that records the refunds as pending.
 */
export class RequestOwedRefundsCommandHandler extends CommandHandler<RequestOwedRefundsCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(_event: RequestOwedRefundsCommandEvent, _context: ExecutionContext): Promise<IResult<unknown>> {
    const owed = await this.payments.findOwedRefunds(REFUND_BATCH);

    let requested = 0;
    for (const payment of owed) {
      if (payment.providerPaymentId === null) continue;

      let askedHere = 0;
      for (const refund of payment.owedRefunds) {
        const asked = await this.provider.refund({
          payment: payment.providerPaymentId,
          amount: refund.amount,
          currency: payment.currency,
          reference: payment.bookingId,
          idempotencyKey: payment.refundIdempotencyKey(refund),
        });
        if (asked.isFailure()) continue;

        const pending = payment.requestRefund(refund.id, asked.data);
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
