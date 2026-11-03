import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { ITouristTaxLedger } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';
import {
  disputeEntries,
  paymentEntries,
  providerMoment,
  refundEntries,
} from '@Contexts/Payments/Application/Statement/StatementEntries';
import { touristTaxEntry } from '@Contexts/Payments/Application/TouristTax/TouristTaxEntries';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { ApplyPaymentEventEventCommandEvent } from './ApplyPaymentEventEventCommandEvent';

/**
 * The provider's webhooks about a payment under way and about its refund, the only ones this command applies (ADR 32, ADR 33, ADR 34).
 */
const PAYMENT_EVENTS = [
  'payment.requires_action',
  'payment.succeeded',
  'payment.failed',
  'refund.succeeded',
  'refund.failed',
  'dispute.created',
  'dispute.closed',
];

/**
 * Applies a payment webhook, once (ADR 32). `payment.requires_action` makes the payment under way wait for the traveller's
 * action, at the page the provider named (ADR 33); `payment.succeeded` makes it paid, with the fee the provider gave;
 * `payment.failed` makes it due again, so that the traveller may pay with a new payment. A payment OpenStay does not know is
 * nothing to move. The money a success or a refund confirms is taken down in the host's ledger, in the same transaction, at the
 * moment the provider gave (ADR 39). The event is recorded in the transaction that applies it, as every webhook is (ADR 29), so
 * that the provider's sending it again changes nothing. The tourist tax a paid booking carries is taken down in the same transaction, as
 * the money is (ADR 42). `dispute.created` holds the payment's payout (ADR 43); `dispute.closed` releases it when won, and takes the
 * disputed amount out of the host's money when lost, in the same transaction as the outcome.
 */
export class ApplyPaymentEventEventCommandHandler extends CommandHandler<ApplyPaymentEventEventCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly events: IProviderEvents,
    private readonly ledger: IStatementLedger,
    private readonly taxLedger: ITouristTaxLedger,
  ) {
    super();
  }

  async execute({ payload }: ApplyPaymentEventEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (!PAYMENT_EVENTS.includes(payload.type)) return Result.ok();
    if (await this.events.has(payload.id)) return Result.ok();

    const applied = payload.type.startsWith('refund.')
      ? await this.applyRefund(payload, context)
      : payload.type.startsWith('dispute.')
        ? await this.applyDispute(payload, context)
        : await this.applyPayment(payload, context);
    if (applied.isFailure()) return applied;

    await this.events.record(payload.id);
    return Result.ok();
  }

  /** A refund is about the booking it refunds, which is the reference the provider was given (ADR 34). */
  private async applyRefund(payload: ProviderEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, reference, amount, payment: providerPaymentId } = payload.data;
    if (typeof reference !== 'string') return Result.ok();

    const payment = await this.payments.findByBooking(reference);
    if (!payment) return Result.ok();

    if (payload.type === 'refund.failed') {
      payment.receiveRefundFailed({ id, amount });
    } else {
      const made = payment.receiveRefundSucceeded({ id, payment: providerPaymentId, amount });
      if (made.isFailure()) return made;
    }
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(payment, context);
    if (payload.type === 'refund.succeeded') {
      await this.ledger.record(refundEntries(payment, id, providerMoment(payload.created).toISOString()));
      await this.recordTax(payment);
    }
    return Result.ok();
  }

  /** A dispute is about the payment the provider took, which is the provider's id of it, not the booking's reference (ADR 43). */
  private async applyDispute(payload: ProviderEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, payment: providerPaymentId, amount, outcome } = payload.data;
    if (typeof providerPaymentId !== 'string') return Result.ok();

    const payment = await this.payments.findByProviderPaymentId(providerPaymentId);
    if (!payment) return Result.ok();

    if (payload.type === 'dispute.created') {
      const opened = payment.openDispute({ id, amount });
      if (opened.isFailure()) return opened;
    } else {
      const closed = payment.closeDispute({ id, amount, outcome });
      if (closed.isFailure()) return closed;
    }
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(payment, context);
    if (payload.type === 'dispute.closed' && outcome === 'lost') {
      await this.ledger.record(disputeEntries(payment, id, amount, providerMoment(payload.created).toISOString()));
    }
    return Result.ok();
  }

  private async applyPayment(payload: ProviderEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, amount, fee, reason, actionUrl } = payload.data;
    if (typeof id === 'string') {
      const payment = await this.payments.findByProviderPaymentId(id);
      if (payment) {
        const before = payment.status;
        if (payload.type === 'payment.failed') {
          payment.receiveFailed(typeof reason === 'string' ? reason : 'unknown');
        } else if (payload.type === 'payment.requires_action') {
          const waiting = payment.receiveRequiresAction({ amount, actionUrl });
          if (waiting.isFailure()) return waiting;
        } else {
          const succeeded = payment.receiveSucceeded({ amount, fee });
          if (succeeded.isFailure()) return succeeded;
        }
        const saved = await this.payments.save(payment);
        if (saved.isFailure()) return saved;
        this.publishDomainEvents(payment, context);
        if (before !== 'paid' && payment.status === 'paid') {
          await this.ledger.record(paymentEntries(payment, providerMoment(payload.created).toISOString()));
          await this.recordTax(payment);
        }
      }
    }
    return Result.ok();
  }

  /** The tourist tax the payment makes for the ledger, if it makes any, in the transaction that confirmed the money (ADR 42). */
  private async recordTax(payment: Payment): Promise<void> {
    const entry = touristTaxEntry(payment);
    if (entry) await this.taxLedger.record(entry);
  }
}
