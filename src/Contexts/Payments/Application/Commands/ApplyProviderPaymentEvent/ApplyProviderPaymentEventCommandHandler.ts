import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyProviderPaymentEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderPaymentEvent/ApplyProviderPaymentEventEventCommandEvent';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/**
 * The provider's word about a payment becomes what OpenStay believes: `payment.succeeded` makes the payment it names paid,
 * with the provider's fee, and `payment.failed` makes it due again, when it is the payment under way. Any other event, a
 * payment nobody here knows and a body that does not say what it must are ignored, not refused: the provider is told it was
 * handled, and sends nothing again.
 */
export class ApplyProviderPaymentEventCommandHandler extends CommandHandler<ApplyProviderPaymentEventEventCommandEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(
    event: ApplyProviderPaymentEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const { type, data } = event.payload;
    if (typeof data !== 'object' || data === null) return Result.ok();

    const { id, fee, reason } = data as { id?: unknown; fee?: unknown; reason?: unknown };
    if (typeof id !== 'string') return Result.ok();
    if (type !== 'payment.succeeded' && type !== 'payment.failed') return Result.ok();

    const payment = await this.payments.findByProviderPayment(id);
    if (!payment) return Result.ok();

    const told: IResult =
      type === 'payment.succeeded'
        ? typeof fee === 'number' && Number.isInteger(fee) && fee >= 0
          ? payment.providerSucceeded({ providerPaymentId: id, fee })
          : Result.ok()
        : payment.providerFailed({ providerPaymentId: id, reason: typeof reason === 'string' ? reason : '' });
    return this.keep(payment, told, context);
  }

  private async keep(payment: Payment, told: IResult, context: ExecutionContext): Promise<IResult<unknown>> {
    if (told.isFailure()) return told;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
