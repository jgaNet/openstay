import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyProviderPaymentEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderPaymentEvent/ApplyProviderPaymentEventEventCommandEvent';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { providerMoment } from '@Contexts/Payments/Application/ProviderMoment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/**
 * The provider's word about a payment becomes what OpenStay believes: `payment.requires_action` makes the payment under way
 * wait for the traveller's action, at the url the provider gave; `payment.succeeded` makes the payment it names paid, with
 * the provider's fee; and `payment.failed` makes it due again, when it is the payment under way. Any other event, a payment
 * nobody here knows and a body that does not say what it must are ignored, not refused: the provider is told it was
 * handled, and sends nothing again.
 *
 * The provider's word about a refund is applied the same way: `data` is the refund, and `payment` the provider's payment it is
 * for. `refund.succeeded` makes the refund done, the only word that does (docs/adr/0033-refunds-through-the-provider.md), and
 * `refund.failed` makes it owed again.
 *
 * A dispute is the same: `data` is the dispute and `payment` the provider's payment it is for. `dispute.created` makes the paid payment
 * disputed, which holds its payout, and `dispute.closed` closes it, won or lost (docs/adr/0041-disputes.md).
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
    const { id: eventId, type, created, data } = event.payload;
    if (typeof eventId !== 'string' || typeof data !== 'object' || data === null) return Result.ok();

    const {
      id,
      fee,
      reason,
      actionUrl,
      payment: refundedPayment,
      amount,
      outcome,
    } = data as {
      id?: unknown;
      payment?: unknown;
      amount?: unknown;
      fee?: unknown;
      reason?: unknown;
      actionUrl?: unknown;
      outcome?: unknown;
    };
    if (typeof id !== 'string') return Result.ok();
    const isRefund = type === 'refund.succeeded' || type === 'refund.failed';
    const isDispute = type === 'dispute.created' || type === 'dispute.closed';
    if (
      !isRefund &&
      !isDispute &&
      type !== 'payment.succeeded' &&
      type !== 'payment.failed' &&
      type !== 'payment.requires_action'
    ) {
      return Result.ok();
    }
    if ((isRefund || isDispute) && typeof refundedPayment !== 'string') return Result.ok();

    const payment = await this.payments.findByProviderPayment(isRefund || isDispute ? String(refundedPayment) : id);
    if (!payment) return Result.ok();

    if (!(await this.events.recordOnce(eventId, type))) return Result.ok();

    const at = providerMoment(created);
    const told: IResult = this.tell(
      payment,
      { type, id, fee, reason, actionUrl, payment: refundedPayment, amount, outcome },
      at,
    );
    return this.keep(payment, told, context);
  }

  /** What the provider's word says about the payment; a word whose body does not say what it must is left unheard. */
  private tell(
    payment: Payment,
    word: {
      type: string;
      id: string;
      fee: unknown;
      reason: unknown;
      actionUrl: unknown;
      payment: unknown;
      amount: unknown;
      outcome: unknown;
    },
    at: Date,
  ): IResult {
    const { type, id, fee, reason, actionUrl } = word;
    if (type === 'dispute.created') {
      return typeof word.amount === 'number' && Number.isInteger(word.amount)
        ? payment.disputeOpened({ providerPaymentId: String(word.payment), disputeId: id, amount: word.amount })
        : Result.ok();
    }
    if (type === 'dispute.closed') {
      return word.outcome === 'won' || word.outcome === 'lost'
        ? payment.disputeClosed({
            providerPaymentId: String(word.payment),
            disputeId: id,
            outcome: word.outcome,
            at,
          })
        : Result.ok();
    }
    if (type === 'refund.failed') {
      return payment.refundFailed({ providerPaymentId: String(word.payment), providerRefundId: id });
    }
    if (type === 'refund.succeeded') {
      return typeof word.amount === 'number' && Number.isInteger(word.amount)
        ? payment.refundSucceeded({
            providerPaymentId: String(word.payment),
            providerRefundId: id,
            amount: word.amount,
            at,
          })
        : Result.ok();
    }
    if (type === 'payment.failed') {
      return payment.providerFailed({ providerPaymentId: id, reason: typeof reason === 'string' ? reason : '' });
    }
    if (type === 'payment.requires_action') {
      return typeof actionUrl === 'string' && actionUrl !== ''
        ? payment.requiresAction({ providerPaymentId: id, actionUrl })
        : Result.ok();
    }
    return typeof fee === 'number' && Number.isInteger(fee) && fee >= 0
      ? payment.providerSucceeded({ providerPaymentId: id, fee, at })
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
