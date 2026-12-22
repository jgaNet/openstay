import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { IBookingTotals } from '@Contexts/Payments/Application/Ports/IBookingTotals';
import { ITestHosts } from '@Contexts/Payments/Application/Ports/ITestHosts';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { IPaymentProvider, ProviderPayment } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import {
  PaymentAlreadyPaid,
  PaymentBookingLapsed,
  PaymentDeclaredDirectly,
  PaymentNotDue,
  PaymentOfATestListing,
  PaymentTransferAwaitingHost,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { PaymentOffer } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { digestOfPayment } from '@Contexts/Payments/Domain/Payment/PaymentDigest';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { PayBookingCommandEvent } from './PayBookingCommandEvent';

/**
 * Asks the provider for the payment of the booking's total, for the traveller who made the booking, and answers the provider's
 * payment id and the page to pay on, and the page to act on while the payment waits for the traveller's action (ADR 33). A
 * payment under way is the same payment: asking again asks the provider for nothing. The
 * provider is asked under the payment's attempt key, so a retry after a crash finds its first payment and never a second one
 * (ADR 32). A booking that owes nothing, or is paid, is refused, and so is one whose total Booking now states otherwise than the
 * payment's amount: a move the payment has not followed yet is never paid at the old total (`totals`, ADR 156).
 *
 * A payment asked for with an approval (ADR 100, ADR 112) uses it before its transaction: the approval must be the caller's,
 * granted, still valid, never used, for this operation and for the payment's digest as it stands — the booking, its status, its
 * amount and currency, what was refunded, its transfer's state. A payment the command then refuses gives the approval back. The
 * person then pays at the provider's page the command answers: nothing is charged here.
 *
 * The provider is asked before the transaction opens (ADR 202): its answer may take seconds, and the database's write lock is not
 * held while it does. The transaction then reads the payment afresh, decides again, and starts the payment with the answer when it
 * is still the one asked for (the same attempt key, amount and currency); a payment that changed in between is decided on what it
 * is now, and asks the provider in the transaction only then. The key is the payment's attempt's: an answer asked twice, by two
 * requests at once or by a retry, is the same payment at the provider (ADR 32, ADR 199).
 */
export class PayBookingCommandHandler extends CommandHandler<PayBookingCommandEvent> {
  /** The provider's answer asked before the transaction, under the key it was asked with, for the transaction to use (ADR 202). */
  readonly #asked = new WeakMap<
    PayBookingCommandEvent,
    { key: string; amount: number; currency: string; answer: IResult<ProviderPayment> }
  >();

  constructor(
    private readonly payments: IPaymentRepository,
    private readonly provider: IPaymentProvider,
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
    private readonly totals: IBookingTotals,
    private readonly testHosts: ITestHosts,
  ) {
    super();
  }

  override async handle(operation: IOperation<PayBookingCommandEvent>): Promise<IOperation<PayBookingCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return this.#askThenHandle(operation);

    const payment = await this.payments.findByBooking(payload.bookingId);
    const digest = payment
      ? digestOfPayment({
          bookingId: payload.bookingId,
          status: payment.status,
          amount: payment.amount,
          currency: payment.currency,
          refunded: payment.refunded,
          transferStatus: payment.transfer?.status ?? null,
        })
      : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'PayBooking',
      { id: payload.bookingId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const started = await this.#askThenHandle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, started, this.clock());
    return started;
  }

  /** Asks the provider, when the payment as it stands now needs it, then handles the command, its transaction using the answer. */
  async #askThenHandle(operation: IOperation<PayBookingCommandEvent>): Promise<IOperation<PayBookingCommandEvent>> {
    const { event } = operation;
    const by = operation.context.auth.subjectId;
    const payment = by ? await this.payments.findByBooking(event.payload.bookingId) : undefined;
    if (by && payment && (await this.#decide(payment, by)).ask) {
      const request = { key: payment.providerIdempotencyKey, amount: payment.amount, currency: payment.currency };
      this.#asked.set(event, { ...request, answer: await this.#ask(payment) });
    }
    try {
      return await super.handle(operation);
    } finally {
      this.#asked.delete(event);
    }
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: PayBookingCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute(event: PayBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment) return Result.fail(new PaymentNotDue());

    const decided = await this.#decide(payment, by.data.value);
    if (decided.result) return decided.result;

    const asked = this.#asked.get(event);
    const answer =
      asked &&
      asked.key === payment.providerIdempotencyKey &&
      asked.amount === payment.amount &&
      asked.currency === payment.currency
        ? asked.answer
        : await this.#ask(payment);
    if (answer.isFailure()) return answer;

    const started = payment.start(answer.data);
    if (started.isFailure()) return started;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok(offerOf(payment));
  }

  /**
   * What the payment as it stands asks for: a refusal or the offer under way (`result`), or the provider's payment (`ask`). Decided
   * before the provider is asked, outside the transaction, and again in it, on the payment read afresh.
   */
  async #decide(payment: Payment, by: string): Promise<{ result?: IResult<unknown>; ask?: true }> {
    const may = payment.checkPayBy(by);
    if (may.isFailure()) return { result: may };
    // A booking that lapsed is no longer paid: a payment that succeeds for it is refunded (ADR 34).
    if (payment.lapsed) return { result: Result.fail(new PaymentBookingLapsed()) };
    if (payment.status === 'paid') return { result: Result.fail(new PaymentAlreadyPaid()) };
    // A booking cancelled before it was paid owes nothing (ADR 35): the provider is not asked for it.
    if (payment.cancelled && payment.status === 'due') return { result: Result.fail(new PaymentNotDue()) };
    // A booking the host declared paid directly is not paid through Akoste: the provider is not asked for it (ADR 40).
    if (payment.status === 'declared') return { result: Result.fail(new PaymentDeclaredDirectly()) };
    // A test host's listing is never paid by card (ADR 212): its host declares it paid directly.
    if (payment.status === 'due' && payment.hostId !== null && (await this.testHosts.isTester(payment.hostId)))
      return { result: Result.fail(new PaymentOfATestListing()) };
    if (payment.status === 'pending' || payment.status === 'requires_action')
      return { result: Result.ok(offerOf(payment)) };
    // While the host side checks a proof of transfer, the provider is not asked for the booking (feature 73).
    if (payment.transferAwaitsHost) return { result: Result.fail(new PaymentTransferAwaitingHost()) };
    // A move Booking committed and Payments has not heard yet: the provider is never asked for the old total (ADR 156).
    const follows = payment.checkFollows(await this.totals.totalOf(payment.bookingId));
    if (follows.isFailure()) return { result: follows };
    return { ask: true };
  }

  #ask(payment: Payment): Promise<IResult<ProviderPayment>> {
    return this.provider.createPayment({
      amount: payment.amount,
      currency: payment.currency,
      reference: payment.bookingId,
      idempotencyKey: payment.providerIdempotencyKey,
    });
  }
}

function offerOf(payment: Payment): PaymentOffer {
  const offer: PaymentOffer = { paymentId: payment.providerPaymentId ?? '', payUrl: payment.payUrl ?? '' };
  return payment.actionUrl === null ? offer : { ...offer, actionUrl: payment.actionUrl };
}
