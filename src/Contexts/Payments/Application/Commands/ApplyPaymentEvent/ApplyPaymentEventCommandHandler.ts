import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyPaymentEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandEvent';
import {
  disputeEntries,
  paidEntries,
  providerTime,
  refundEntries,
  touristTaxLines,
} from '@Contexts/Payments/Application/Ledger/LedgerEntries';
import { ILedger } from '@Contexts/Payments/Application/Ports/ILedger';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { IReceipts } from '@Contexts/Payments/Application/Ports/IReceipts';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';
import { Receipt, ReceiptKind } from '@Contexts/Payments/Domain/Receipt/Receipt';

/** The provider's words that move a payment, or its dispute: each is applied to the payment it names (ADR 32, ADR 33, ADR 34, feature 39). */
const MOVES = [
  'payment.requires_action',
  'payment.succeeded',
  'payment.failed',
  'refund.succeeded',
  'refund.failed',
  'dispute.created',
  'dispute.closed',
];

/**
 * The provider's word about a payment, believed and applied once (ADR 32, ADR 33). A payment.requires_action, payment.succeeded or
 * payment.failed moves the payment of the booking it names, if OpenStay owes one, and so does a refund.succeeded or refund.failed of
 * the refund asked for it (ADR 34). A dispute.created or dispute.closed moves the payment the provider names, since a dispute names the
 * provider's payment and not the booking (feature 39). Anything else, or a payment OpenStay does not owe, is ignored and answered as handled.
 * The event's id is kept in the transaction that applies it, so a second delivery changes nothing (ADR 31). A word that makes a
 * movement of money (a payment that is paid, a refund that is refunded, a dispute that is lost) writes its lines to the ledger in the same
 * transaction (feature 35).
 */
export class ApplyPaymentEventCommandHandler extends CommandHandler<ApplyPaymentEventCommandEvent> {
  constructor(
    private payments: IPayments,
    private events: IProviderEvents,
    private ledger: ILedger,
    private receipts: IReceipts,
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
    if (!MOVES.includes(payload.type)) return Result.ok();

    const data = payload.data ?? {};
    const payment = await this.paymentOf(payload.type, data);
    if (!payment) return Result.ok();

    // The id the word carries: a payment's or a refund's at the provider, or a dispute's (feature 39).
    const providerId = typeof data.id === 'string' ? data.id : '';
    const at = providerTime(payload.created);
    const statusBefore = payment.status;
    const refundBefore = payload.type.startsWith('refund.')
      ? payment.refunds.find(refund => refund.providerRefundId === providerId)?.status
      : undefined;
    // A dispute is open or unknown before its close is applied, and closed after it: only the first close writes its line.
    const disputeBefore = payload.type.startsWith('dispute.')
      ? (payment.disputeOf(providerId)?.outcome ?? null)
      : undefined;

    const applied = this.applyWord(payment, payload.type, data, providerId);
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
      // The traveller's receipt for the payment, numbered in this transaction after the payment was saved (feature 46).
      const receipt = await this.issueReceipt('payment', payment, payment.amount, at, payload.id, context);
      if (receipt.isFailure()) return receipt;
    }
    if (payload.type === 'refund.succeeded' && refundBefore === 'requested') {
      const refund = payment.refunds.find(item => item.providerRefundId === providerId);
      if (refund?.status === 'refunded') {
        await this.ledger.record(refundEntries(payment, refund, at, payload.id));
        // The traveller's receipt for the refund, for what was refunded, in the amount positive (feature 46).
        const receipt = await this.issueReceipt('refund', payment, refund.amount, at, payload.id, context);
        if (receipt.isFailure()) return receipt;
      }
    }
    // A dispute is lost once: the disputed amount leaves the host's statement when it closes lost, and not again (feature 39).
    if (payload.type === 'dispute.closed' && disputeBefore === null) {
      const dispute = payment.disputeOf(providerId);
      if (dispute?.outcome === 'lost') await this.ledger.record(disputeEntries(payment, dispute, at, payload.id));
    }

    return Result.ok();
  }

  /**
   * Numbers the receipt of a movement the provider confirmed and stores it, in the transaction that stores the movement (feature 46,
   * ADR 50). The number is taken after the payment's version check has passed, so a conflict takes no number.
   */
  private async issueReceipt(
    kind: ReceiptKind,
    payment: Payment,
    amount: number,
    at: string,
    providerEventId: string,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const number = await this.receipts.nextNumber();
    const issued = Receipt.issue({
      number,
      kind,
      bookingId: payment.bookingId,
      payerId: payment.payerId,
      amount,
      at,
      providerEventId,
    });
    if (issued.isFailure()) return issued;

    const saved = await this.receipts.save(issued.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(issued.data, context);
    return Result.ok();
  }

  /** The payment a word is about: a payment's and a refund's name their booking (ADR 32, ADR 34); a dispute's names the provider's payment. */
  private paymentOf(type: string, data: Record<string, unknown>): Promise<Payment | null> {
    if (type.startsWith('dispute.')) {
      return typeof data.payment === 'string'
        ? this.payments.loadForProviderPayment(data.payment)
        : Promise.resolve(null);
    }
    return typeof data.reference === 'string' ? this.payments.loadForBooking(data.reference) : Promise.resolve(null);
  }

  /** Applies the word to the payment it is about, in the aggregate's own terms; the provider's fields are validated there. */
  private applyWord(
    payment: Payment,
    type: string,
    data: Record<string, unknown>,
    providerId: string,
  ): IResult<unknown> {
    switch (type) {
      // A refund's word carries the refund's id as its data's id (ADR 34).
      case 'refund.succeeded':
        return payment.refundSucceeded({ providerRefundId: providerId });
      case 'refund.failed':
        return payment.refundFailed({ providerRefundId: providerId });
      case 'payment.requires_action':
        return payment.requiresAction({
          providerPaymentId: providerId,
          actionUrl: typeof data.actionUrl === 'string' ? data.actionUrl : '',
        });
      case 'payment.succeeded':
        return payment.providerSucceeded({
          providerPaymentId: providerId,
          fee: typeof data.fee === 'number' ? data.fee : Number.NaN,
        });
      // A dispute's word carries the dispute's id as its data's id, and names the provider's payment it is about as `payment` (feature 39).
      case 'dispute.created':
        return payment.disputeOpened({
          providerDisputeId: providerId,
          providerPaymentId: typeof data.payment === 'string' ? data.payment : '',
          amount: typeof data.amount === 'number' ? data.amount : Number.NaN,
        });
      case 'dispute.closed':
        return payment.disputeClosed({
          providerDisputeId: providerId,
          providerPaymentId: typeof data.payment === 'string' ? data.payment : '',
          amount: typeof data.amount === 'number' ? data.amount : Number.NaN,
          outcome: typeof data.outcome === 'string' ? data.outcome : '',
        });
      default:
        return payment.providerFailed({
          providerPaymentId: providerId,
          reason: typeof data.reason === 'string' ? data.reason : null,
        });
    }
  }
}
