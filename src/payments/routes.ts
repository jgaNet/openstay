import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors, Refusal } from '../errors';
import { isAccountStatus, AccountStatus, PaymentProvider } from './provider';
import { PayoutAccounts } from './payout-accounts';
import type { BookingPayments } from './booking-payments';
import { checkSignature, eventOf, type ProviderEvent } from './webhook';
import type { Refunds } from './refunds';
import type { Disputes, DisputeOutcome, ProviderDisputeEvent } from './disputes';
import type { Payouts } from './payouts';
import type { WebhookEvents } from './webhook-events';
import type { Donations } from '../donations/donations';

/**
 * The payout account routes. Only a signed-in host has one, and reads only their own. Opening it needs the payment provider:
 * on a server without one the request is refused (409), while reading the account needs nothing from the provider.
 */
export async function payoutAccountRoutes(
  app: FastifyInstance,
  {
    accounts,
    payoutAccounts,
    provider,
  }: { accounts: Accounts; payoutAccounts: PayoutAccounts; provider: PaymentProvider | undefined },
) {
  app.setErrorHandler(answerErrors);

  const host = [requireAccount(accounts), requireRole('host')];

  app.post('/hosts/me/payout-account', { preValidation: host }, async (request, reply) => {
    if (provider === undefined) {
      throw new Refusal(409, 'payments are not set up on this server');
    }
    const { account, opened } = await payoutAccounts.open(request.account!.id, provider);
    return reply.code(opened ? 201 : 200).send(account);
  });

  app.get('/hosts/me/payout-account', { preValidation: host }, async (request, reply) => {
    const account = await payoutAccounts.forHost(request.account!.id);
    if (account === undefined) {
      throw new Refusal(404, 'the host has no payout account yet');
    }
    return reply.code(200).send(account);
  });
}

/**
 * The payment provider's webhooks. Each one is checked against `PAYMENT_WEBHOOK_SECRET` before anything else: one not signed
 * as the provider signs them, or not fresh, is refused (400) and changes nothing. A payment or account event whose data does
 * not name what it is about (and, for a success, its fee, and for an action request, its action url) is refused (400) before
 * anything is applied. A valid one is applied once per event id (see `WebhookEvents`): one delivered again changes nothing. It
 * is answered 2xx whether it is acted on or not, so the provider does not send it again. A refund event whose data does not
 * name the refund and its payment is refused (400) the same way, and a payout event whose data does not name the payout and its
 * booking reference is refused (400) likewise. A dispute event whose data does not name the dispute, its payment and its amount
 * (and, for a close, its outcome, `won` or `lost`) is refused (400) likewise. After an event is applied, `afterChange` is called, so the
 * background work that follows (a refund of a payment paid too late, say) runs without waiting for its next time. A payment event
 * about a donation (request 80) settles that donation, and no booking's payment: a donation's success makes no receipt.
 */
export async function paymentWebhookRoutes(
  app: FastifyInstance,
  {
    payoutAccounts,
    bookingPayments,
    donations,
    refunds,
    payouts,
    disputes,
    webhookEvents,
    webhookSecret,
    afterChange,
  }: {
    payoutAccounts: PayoutAccounts;
    bookingPayments: BookingPayments;
    donations: Donations;
    refunds: Refunds;
    payouts: Payouts;
    disputes: Disputes;
    webhookEvents: WebhookEvents;
    webhookSecret: string | undefined;
    afterChange: () => void;
  },
) {
  app.setErrorHandler(answerErrors);

  // The body is kept exactly as it was sent: the signature is over those bytes, and parsing them would lose them. The JSON
  // parser of the application is replaced here, for this plugin's routes only, and so is the parser of any other type.
  const keepBody = (_request: unknown, body: string, done: (error: Error | null, body?: string) => void) =>
    done(null, body);
  app.addContentTypeParser('application/json', { parseAs: 'string' }, keepBody);
  app.addContentTypeParser('*', { parseAs: 'string' }, keepBody);

  app.post<{ Body: string }>('/payments/webhook', async (request, reply) => {
    const body = typeof request.body === 'string' ? request.body : '';
    checkSignature(body, request.headers['provider-signature'] as string | undefined, webhookSecret, new Date());
    const event = eventOf(body);
    const apply = changeOf(event, { payoutAccounts, bookingPayments, donations, refunds, payouts, disputes });
    await webhookEvents.receive(event, apply);
    afterChange();
    return reply.code(200).send({ received: true });
  });
}

/**
 * The change an event makes to OpenStay's records, as a function that makes it. An event whose data does not name what it
 * is about is refused (400) here, before anything is changed. An event OpenStay does not act on makes no change.
 */
function changeOf(
  event: ProviderEvent,
  {
    payoutAccounts,
    bookingPayments,
    donations,
    refunds,
    payouts,
    disputes,
  }: {
    payoutAccounts: PayoutAccounts;
    bookingPayments: BookingPayments;
    donations: Donations;
    refunds: Refunds;
    payouts: Payouts;
    disputes: Disputes;
  },
): () => void {
  if (event.type === 'account.updated') {
    const update = accountUpdateOf(event.data);
    if (update === undefined) {
      throw new Refusal(400, 'the account update does not name an account and its status');
    }
    return () => payoutAccounts.applyProviderStatus(update.id, update.status, event.created);
  }
  if (event.type === 'payment.requires_action') {
    const action = actionOf(event.data);
    if (action === undefined) {
      throw new Refusal(400, 'the payment does not name its id and its action url');
    }
    return () => bookingPayments.applyRequiresAction(action.id, action.actionUrl);
  }
  // What settles a payment, a refund or a payout is dated by the provider's webhook, not by when it is applied.
  const settledAt = timeOf(event.created);
  if (event.type === 'payment.succeeded') {
    const paid = paidOf(event.data);
    if (paid === undefined) {
      throw new Refusal(400, 'the payment does not name its id and its fee');
    }
    return async () => {
      await bookingPayments.applySucceeded(paid.id, paid.fee, settledAt);
      await donations.applySucceeded(paid.id, paid.fee, settledAt);
    };
  }
  if (event.type === 'payment.failed') {
    const id = idOf(event.data);
    if (id === undefined) {
      throw new Refusal(400, 'the payment does not name its id');
    }
    return async () => {
      await bookingPayments.applyFailed(id);
      await donations.applyFailed(id);
    };
  }
  if (event.type === 'refund.succeeded' || event.type === 'refund.failed') {
    const report = refundOf(event.data);
    if (report === undefined) {
      throw new Refusal(400, 'the refund does not name its id and its payment');
    }
    const outcome = event.type === 'refund.succeeded' ? 'succeeded' : 'failed';
    return () => refunds.applyReport(report, outcome, settledAt);
  }
  if (event.type === 'payout.paid' || event.type === 'payout.failed') {
    const report = payoutOf(event.data);
    if (report === undefined) {
      throw new Refusal(400, 'the payout does not name its id and its reference');
    }
    const outcome = event.type === 'payout.paid' ? 'paid' : 'failed';
    return () => payouts.applyReport(report, outcome, settledAt);
  }
  if (event.type === 'dispute.created') {
    const report = disputeOf(event.data);
    if (report === undefined) {
      throw new Refusal(400, 'the dispute does not name its id, its payment and its amount');
    }
    return () => disputes.applyCreated(report);
  }
  if (event.type === 'dispute.closed') {
    const report = disputeOf(event.data);
    const outcome = disputeOutcomeOfEvent(event.data);
    if (report === undefined || outcome === undefined) {
      throw new Refusal(400, 'the dispute does not name its id, its payment, its amount and its outcome');
    }
    return () => disputes.applyClosed(report, outcome, settledAt);
  }
  return () => undefined;
}

/** The id, payment and amount (whole cents, more than 0) of a dispute event's dispute, or `undefined` when any is missing. */
function disputeOf(data: object): ProviderDisputeEvent | undefined {
  const dispute = data as { id?: unknown; payment?: unknown; amount?: unknown };
  if (
    typeof dispute.id !== 'string' ||
    typeof dispute.payment !== 'string' ||
    typeof dispute.amount !== 'number' ||
    !Number.isSafeInteger(dispute.amount) ||
    dispute.amount <= 0
  ) {
    return undefined;
  }
  return { id: dispute.id, payment: dispute.payment, amount: dispute.amount };
}

/** The outcome a `dispute.closed` event carries, `won` or `lost`, or `undefined` when it carries neither. */
function disputeOutcomeOfEvent(data: object): DisputeOutcome | undefined {
  const outcome = (data as { outcome?: unknown }).outcome;
  return outcome === 'won' || outcome === 'lost' ? outcome : undefined;
}

/** The ISO time of a webhook's `created` (unix seconds). Refuses (400) a time no date can hold, which no provider sends. */
function timeOf(created: number): string {
  const time = new Date(created * 1000);
  if (Number.isNaN(time.getTime())) {
    throw new Refusal(400, 'the webhook is not a provider event');
  }
  return time.toISOString();
}

/** The id and booking reference of a payout event's payout, or `undefined` when either is missing. */
function payoutOf(data: object): { id: string; reference: string } | undefined {
  const payout = data as { id?: unknown; reference?: unknown };
  if (typeof payout.id !== 'string' || typeof payout.reference !== 'string') {
    return undefined;
  }
  return { id: payout.id, reference: payout.reference };
}

/** The id and payment of a refund event's refund, or `undefined` when either is missing. */
function refundOf(data: object): { id: string; payment: string } | undefined {
  const refund = data as { id?: unknown; payment?: unknown };
  if (typeof refund.id !== 'string' || typeof refund.payment !== 'string') {
    return undefined;
  }
  return { id: refund.id, payment: refund.payment };
}

/** The account and status an `account.updated` event carries, or `undefined` when it carries neither as the API says. */
function accountUpdateOf(data: object): { id: string; status: AccountStatus } | undefined {
  const account = data as { id?: unknown; status?: unknown };
  if (typeof account.id !== 'string' || !isAccountStatus(account.status)) {
    return undefined;
  }
  return { id: account.id, status: account.status };
}

/** The id and action url of a `payment.requires_action` event's payment, or `undefined` when either is missing. */
function actionOf(data: object): { id: string; actionUrl: string } | undefined {
  const id = idOf(data);
  const actionUrl = (data as { actionUrl?: unknown }).actionUrl;
  if (id === undefined || typeof actionUrl !== 'string') {
    return undefined;
  }
  return { id, actionUrl };
}

/** The id of the payment a payment event's data is, or `undefined` when it does not name one. */
function idOf(data: object): string | undefined {
  const id = (data as { id?: unknown }).id;
  return typeof id === 'string' ? id : undefined;
}

/** The id and fee (whole cents, 0 or more) of a `payment.succeeded` event's payment, or `undefined` when either is missing. */
function paidOf(data: object): { id: string; fee: number } | undefined {
  const id = idOf(data);
  const fee = (data as { fee?: unknown }).fee;
  if (id === undefined || typeof fee !== 'number' || !Number.isSafeInteger(fee) || fee < 0) {
    return undefined;
  }
  return { id, fee };
}
