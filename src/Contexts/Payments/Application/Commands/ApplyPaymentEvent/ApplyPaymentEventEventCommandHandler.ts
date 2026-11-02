import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { ApplyPaymentEventEventCommandEvent } from './ApplyPaymentEventEventCommandEvent';

/**
 * Applies a payment webhook, once (ADR 32). `payment.succeeded` makes the payment under way paid, with the fee the provider gave;
 * `payment.failed` makes it due again, so that the traveller may pay with a new payment. A payment OpenStay does not know is
 * nothing to move. The event is recorded in the transaction that applies it, as every webhook is (ADR 29), so that the
 * provider's sending it again changes nothing.
 */
export class ApplyPaymentEventEventCommandHandler extends CommandHandler<ApplyPaymentEventEventCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly events: IProviderEvents,
  ) {
    super();
  }

  async execute({ payload }: ApplyPaymentEventEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (payload.type !== 'payment.succeeded' && payload.type !== 'payment.failed') return Result.ok();
    if (await this.events.has(payload.id)) return Result.ok();

    const { id, amount, fee, reason } = payload.data;
    if (typeof id === 'string') {
      const payment = await this.payments.findByProviderPaymentId(id);
      if (payment) {
        if (payload.type === 'payment.failed') {
          payment.receiveFailed(typeof reason === 'string' ? reason : 'unknown');
        } else {
          const succeeded = payment.receiveSucceeded({ amount, fee });
          if (succeeded.isFailure()) return succeeded;
        }
        const saved = await this.payments.save(payment);
        if (saved.isFailure()) return saved;
        this.publishDomainEvents(payment, context);
      }
    }

    await this.events.record(payload.id);
    return Result.ok();
  }
}
