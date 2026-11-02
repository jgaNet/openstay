import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyProviderPaymentEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderPaymentEvent/ApplyProviderPaymentEventEventCommandEvent';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/**
 * The provider's word about a payment becomes what OpenStay believes: `payment.requires_action` makes the payment under way
 * wait for the traveller's action, at the url the provider gave; `payment.succeeded` makes the payment it names paid, with
 * the provider's fee; and `payment.failed` makes it due again, when it is the payment under way. Any other event, a payment
 * nobody here knows and a body that does not say what it must are ignored, not refused: the provider is told it was
 * handled, and sends nothing again.
 *
 * Each event is applied once (docs/adr/0031-webhooks-as-they-come.md): its id is recorded in the transaction that applies
 * it, so a delivery of an event already heard changes nothing. A payment nobody knows records nothing, so that a delivery
 * after the payment is opened can still be applied.
 */
export class ApplyProviderPaymentEventCommandHandler extends CommandHandler<ApplyProviderPaymentEventEventCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly events: IProviderEvents,
  ) {
    super();
  }

  async execute(
    event: ApplyProviderPaymentEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const { id: eventId, type, data } = event.payload;
    if (typeof eventId !== 'string' || typeof data !== 'object' || data === null) return Result.ok();

    const { id, fee, reason, actionUrl } = data as {
      id?: unknown;
      fee?: unknown;
      reason?: unknown;
      actionUrl?: unknown;
    };
    if (typeof id !== 'string') return Result.ok();
    if (type !== 'payment.succeeded' && type !== 'payment.failed' && type !== 'payment.requires_action') {
      return Result.ok();
    }

    const payment = await this.payments.findByProviderPayment(id);
    if (!payment) return Result.ok();

    if (!(await this.events.recordOnce(eventId, type))) return Result.ok();

    const told: IResult = this.tell(payment, { type, id, fee, reason, actionUrl });
    return this.keep(payment, told, context);
  }

  /** What the provider's word says about the payment; a word whose body does not say what it must is left unheard. */
  private tell(
    payment: Payment,
    word: { type: string; id: string; fee: unknown; reason: unknown; actionUrl: unknown },
  ): IResult {
    const { type, id, fee, reason, actionUrl } = word;
    if (type === 'payment.failed') {
      return payment.providerFailed({ providerPaymentId: id, reason: typeof reason === 'string' ? reason : '' });
    }
    if (type === 'payment.requires_action') {
      return typeof actionUrl === 'string' && actionUrl !== ''
        ? payment.requiresAction({ providerPaymentId: id, actionUrl })
        : Result.ok();
    }
    return typeof fee === 'number' && Number.isInteger(fee) && fee >= 0
      ? payment.providerSucceeded({ providerPaymentId: id, fee })
      : Result.ok();
  }

  private async keep(payment: Payment, told: IResult, context: ExecutionContext): Promise<IResult<unknown>> {
    if (told.isFailure()) return told;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
