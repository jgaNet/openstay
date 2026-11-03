import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyPaymentEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandEvent';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * The provider's word about a payment, believed and applied once (ADR 32, ADR 33). A payment.requires_action, payment.succeeded or
 * payment.failed moves the payment of the booking it names, if OpenStay owes one, and so does a refund.succeeded or refund.failed of
 * the refund asked for it (ADR 34); anything else, or a payment OpenStay does not owe, is ignored and answered as handled.
 * The event's id is kept in the transaction that applies it, so a second delivery changes nothing (ADR 31).
 */
export class ApplyPaymentEventCommandHandler extends CommandHandler<ApplyPaymentEventCommandEvent> {
  constructor(
    private payments: IPayments,
    private events: IProviderEvents,
  ) {
    super();
  }

  async execute({ payload }: ApplyPaymentEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (await this.events.recorded(payload.id)) return Result.ok();

    const applied = await this.applyPayment(payload, context);
    if (applied.isFailure()) return applied;

    return this.events.record(payload.id, payload.type);
  }

  private async applyPayment(
    payload: ApplyPaymentEventCommandEvent['payload'],
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const moves = [
      'payment.requires_action',
      'payment.succeeded',
      'payment.failed',
      'refund.succeeded',
      'refund.failed',
    ];
    if (!moves.includes(payload.type)) return Result.ok();

    const data = payload.data ?? {};
    // The provider's payment names the booking it is for as its reference (ADR 32).
    const payment = typeof data.reference === 'string' ? await this.payments.loadForBooking(data.reference) : null;
    if (!payment) return Result.ok();

    const providerPaymentId = typeof data.id === 'string' ? data.id : '';
    // A refund's word carries the refund's id as its data's id (ADR 34).
    const applied =
      payload.type === 'refund.succeeded'
        ? payment.refundSucceeded({ providerRefundId: providerPaymentId })
        : payload.type === 'refund.failed'
          ? payment.refundFailed({ providerRefundId: providerPaymentId })
          : payload.type === 'payment.requires_action'
            ? payment.requiresAction({
                providerPaymentId,
                actionUrl: typeof data.actionUrl === 'string' ? data.actionUrl : '',
              })
            : payload.type === 'payment.succeeded'
              ? payment.providerSucceeded({
                  providerPaymentId,
                  fee: typeof data.fee === 'number' ? data.fee : Number.NaN,
                })
              : payment.providerFailed({
                  providerPaymentId,
                  reason: typeof data.reason === 'string' ? data.reason : null,
                });
    if (applied.isFailure()) return applied;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(payment, context);

    return Result.ok();
  }
}
