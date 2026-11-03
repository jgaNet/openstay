import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';

/**
 * The sweep that asks the provider for the refunds owed (ADR 34, ADR 35): a payment refunds what is owed for its booking, the whole payment
 * when it lapsed and what the cancellation says is refundable when it was cancelled, by `POST /refunds` with the booking as its reference. The provider may refuse; the refund then stays owed, and the next run asks again,
 * under a new key, until the provider accepts it. The composition root runs it on the jobs timer, so it is no command.
 *
 * Each refund is asked in a transaction of its own, read afresh, so a refund that was asked meanwhile is left as it is.
 */
export class RequestRefundsSweep {
  constructor(
    private payments: IPayments,
    private provider: IPaymentProvider,
  ) {}

  /** Asks for every refund owed; answers how many the provider accepted in this run. */
  async run(context: ExecutionContext): Promise<number> {
    const owed = await this.payments.findOwedRefunds();

    let requested = 0;
    for (const payment of owed) {
      const result = await context.withTransaction(() => this.askOne(payment.bookingId));
      if (result.isFailure()) {
        context.logger?.warn(`The refund for booking ${payment.bookingId} was not requested: ${result.error.message}`, {
          traceId: context.traceId,
        });
      } else if (result.data) {
        requested++;
      }
    }
    return requested;
  }

  /** Answers whether the provider accepted the refund this time: false when it refused, or when the refund was not owed any more. */
  private async askOne(bookingId: string): Promise<IResult<boolean>> {
    const payment = await this.payments.loadForBooking(bookingId);
    if (!payment || !payment.refundOwed || payment.providerPaymentId === null) return Result.ok(false);

    const asked = await this.provider.createRefund({
      payment: payment.providerPaymentId,
      amount: payment.refundAmount,
      reference: payment.bookingId,
      idempotencyKey: `refund:${payment._id.value}:${payment.nextRefundAttempt()}`,
    });
    if (asked.isFailure()) {
      // A refusal is counted and kept: the refund stays owed, and the next run asks again under the next key.
      const counted = payment.refundRefused();
      if (counted.isFailure()) return Result.fail(counted.error);
      const saved = await this.payments.save(payment);
      if (saved.isFailure()) return Result.fail(saved.error);
      return Result.ok(false);
    }

    const requested = payment.refundRequested({
      refundId: asked.data.id,
      providerStatus: asked.data.status,
      amount: asked.data.amount,
    });
    if (requested.isFailure()) return Result.fail(requested.error);
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return Result.fail(saved.error);
    return Result.ok(true);
  }
}
