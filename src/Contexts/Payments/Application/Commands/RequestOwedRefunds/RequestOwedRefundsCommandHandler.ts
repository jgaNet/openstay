import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { RequestOwedRefundsCommandEvent } from './RequestOwedRefundsCommandEvent';

/** At most this many refunds are asked of the provider by one run; the rest are taken by the next run. */
export const REFUND_BATCH = 20;

/**
 * Asks the provider to refund each payment whose refund is owed, the amount the refund owes (ADR 34, ADR 35). The provider is asked
 * under the refund's key for this asking, with the booking as the reference. A refusal, a silence or an answer that is not the refund
 * asked for leaves the refund owed, and the next run asks again; one payment's failure does not stop the others. The provider's answer
 * is recorded in the transaction that records the refund as pending.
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
      const refund = payment.refund;
      if (payment.providerPaymentId === null || refund === null) continue;

      const asked = await this.provider.refund({
        payment: payment.providerPaymentId,
        amount: refund.amount,
        reference: payment.bookingId,
        idempotencyKey: payment.refundIdempotencyKey,
      });
      if (asked.isFailure()) continue;

      const pending = payment.requestRefund(asked.data);
      if (pending.isFailure()) continue;

      const saved = await this.payments.save(payment);
      if (saved.isFailure()) continue;
      requested += 1;
    }
    return Result.ok({ requested });
  }
}
