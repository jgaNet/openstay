import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The sweep that asks the provider for the refunds that are owed: a cancelled booking's, the whole of a payment taken after
 * its booking lapsed, or a host's, with the booking as the reference (docs/adr/0032, docs/adr/0033, docs/adr/0034). A provider that refuses leaves the
 * refund owed, so the next sweep asks again; a refund the provider later says failed is owed again, and asked as a new one.
 * The idempotency key names the refund and its attempt, so asking again never refunds twice. It is not a command: no one asks
 * for it.
 */
export class AskOwedRefundsSweep {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly provider: IPaymentProvider,
  ) {}

  /** Asks for every refund owed, one at a time; returns how many the provider took, now pending. */
  async run(context: ExecutionContext): Promise<number> {
    let asked = 0;
    for (const owing of await this.payments.findRefundsOwed()) {
      for (const owed of owing.refundsOwed()) {
        const refunded = await this.provider.refund({
          providerPaymentId: owed.providerPaymentId,
          amount: owed.amount,
          reference: owed.bookingId,
          idempotencyKey: `refund:${owed.refundId}:${owed.attempt}`,
        });
        if (refunded.isFailure()) continue;

        const result = await context.withTransaction(() =>
          this.keep(owed.bookingId, owed.refundId, refunded.data.providerRefundId, context),
        );
        if (result.isSuccess()) asked++;
      }
    }
    return asked;
  }

  private async keep(
    bookingId: string,
    refundId: string,
    providerRefundId: string,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(bookingId);
    if (!payment) return Result.ok();

    const asked = payment.refundRequested({ refundId, providerRefundId });
    if (asked.isFailure()) return asked;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
