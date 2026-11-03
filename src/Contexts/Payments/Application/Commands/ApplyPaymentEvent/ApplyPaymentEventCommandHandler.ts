import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyPaymentEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandEvent';
import {
  paidEntries,
  providerTime,
  refundEntries,
  touristTaxLines,
} from '@Contexts/Payments/Application/Ledger/LedgerEntries';
import { ILedger } from '@Contexts/Payments/Application/Ports/ILedger';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';

/**
 * The provider's word about a payment, believed and applied once (ADR 32, ADR 33). A payment.requires_action, payment.succeeded or
 * payment.failed moves the payment of the booking it names, if OpenStay owes one, and so does a refund.succeeded or refund.failed of
 * the refund asked for it (ADR 34); anything else, or a payment OpenStay does not owe, is ignored and answered as handled.
 * The event's id is kept in the transaction that applies it, so a second delivery changes nothing (ADR 31). A word that makes a
 * movement of money (a payment that is paid, a refund that is refunded) writes its lines to the ledger in the same transaction (feature 35).
 */
export class ApplyPaymentEventCommandHandler extends CommandHandler<ApplyPaymentEventCommandEvent> {
  constructor(
    private payments: IPayments,
    private events: IProviderEvents,
    private ledger: ILedger,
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
    const at = providerTime(payload.created);
    const statusBefore = payment.status;
    const refundBefore = payload.type.startsWith('refund.')
      ? payment.refunds.find(refund => refund.providerRefundId === providerPaymentId)?.status
      : undefined;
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

    // A payment is paid once, and a refund is refunded once: a word that changes nothing writes no line (feature 35).
    if (
      payload.type === 'payment.succeeded' &&
      statusBefore !== PaymentStatus.PAID &&
      payment.status === PaymentStatus.PAID
    ) {
      await this.ledger.record(paidEntries(payment, at, payload.id));
      // The city's tourist tax is collected by the same word, once per booking (feature 38).
      await this.ledger.recordTouristTax(touristTaxLines(payment));
    }
    if (payload.type === 'refund.succeeded' && refundBefore === 'requested') {
      const refund = payment.refunds.find(item => item.providerRefundId === providerPaymentId);
      if (refund?.status === 'refunded') await this.ledger.record(refundEntries(payment, refund, at, payload.id));
    }

    return Result.ok();
  }
}
