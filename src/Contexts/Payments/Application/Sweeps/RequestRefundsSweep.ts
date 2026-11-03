import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';

/**
 * The sweep that asks the provider for the refunds owed (ADR 34, ADR 35, ADR 36): each refund of a payment is asked for its amount, with
 * the booking as its reference, whether OpenStay owes it on its own (a lapse or a cancellation) or a host made it. The provider may
 * refuse; the refund then stays owed, and the next run asks again, under a new key, until the provider accepts it. The composition root
 * runs it on the jobs timer, so it is no command.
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
      for (const refund of payment.owedRefunds) {
        const result = await context.withTransaction(() => this.askOne(payment.bookingId, refund.id));
        if (result.isFailure()) {
          context.logger?.warn(
            `The refund ${refund.id} for booking ${payment.bookingId} was not requested: ${result.error.message}`,
            { traceId: context.traceId },
          );
        } else if (result.data) {
          requested++;
        }
      }
    }
    return requested;
  }

  /** Answers whether the provider accepted the refund this time: false when it refused, or when the refund was not owed any more. */
  private async askOne(bookingId: string, refundId: string): Promise<IResult<boolean>> {
    const payment = await this.payments.loadForBooking(bookingId);
    const refund = payment?.refundOf(refundId) ?? null;
    if (!payment || !refund || refund.status !== 'owed' || payment.providerPaymentId === null) return Result.ok(false);

    const asked = await this.provider.createRefund({
      payment: payment.providerPaymentId,
      amount: refund.amount,
      reference: payment.bookingId,
      idempotencyKey: `refund:${refund.id}:${refund.nextAttempt()}`,
    });
    if (asked.isFailure()) {
      // A refusal is counted and kept: the refund stays owed, and the next run asks again under the next key.
      const counted = payment.refundRefused(refund.id);
      if (counted.isFailure()) return Result.fail(counted.error);
      const saved = await this.payments.save(payment);
      if (saved.isFailure()) return Result.fail(saved.error);
      return Result.ok(false);
    }

    const requested = payment.refundRequested({
      refundId: refund.id,
      providerRefundId: asked.data.id,
      providerStatus: asked.data.status,
      amount: asked.data.amount,
    });
    if (requested.isFailure()) return Result.fail(requested.error);
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return Result.fail(saved.error);
    return Result.ok(true);
  }
}
