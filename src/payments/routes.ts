import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors, Refusal } from '../errors';
import { isAccountStatus, AccountStatus, PaymentProvider } from './provider';
import { PayoutAccounts } from './payout-accounts';
import type { BookingPayments } from './booking-payments';
import { checkSignature, eventOf, type ProviderEvent } from './webhook';
import type { WebhookEvents } from './webhook-events';

/**
 * The payout account routes. Only a signed-in host has one, and reads only their own. Opening it needs the payment provider:
 * on a server without one the request is refused (503), while reading the account needs nothing from the provider.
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
      throw new Refusal(503, 'payments are not set up on this server');
    }
    const { account, opened } = await payoutAccounts.open(request.account!.id, provider);
    return reply.code(opened ? 201 : 200).send(account);
  });

  app.get('/hosts/me/payout-account', { preValidation: host }, async (request, reply) => {
    const account = payoutAccounts.forHost(request.account!.id);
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
 * is answered 2xx whether it is acted on or not, so the provider does not send it again.
 */
export async function paymentWebhookRoutes(
  app: FastifyInstance,
  {
    payoutAccounts,
    bookingPayments,
    webhookEvents,
    webhookSecret,
  }: {
    payoutAccounts: PayoutAccounts;
    bookingPayments: BookingPayments;
    webhookEvents: WebhookEvents;
    webhookSecret: string | undefined;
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
    const apply = changeOf(event, { payoutAccounts, bookingPayments });
    webhookEvents.receive(event, apply);
    return reply.code(200).send({ received: true });
  });
}

/**
 * The change an event makes to OpenStay's records, as a function that makes it. An event whose data does not name what it
 * is about is refused (400) here, before anything is changed. An event OpenStay does not act on makes no change.
 */
function changeOf(
  event: ProviderEvent,
  { payoutAccounts, bookingPayments }: { payoutAccounts: PayoutAccounts; bookingPayments: BookingPayments },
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
  if (event.type === 'payment.succeeded') {
    const paid = paidOf(event.data);
    if (paid === undefined) {
      throw new Refusal(400, 'the payment does not name its id and its fee');
    }
    return () => bookingPayments.applySucceeded(paid.id, paid.fee);
  }
  if (event.type === 'payment.failed') {
    const id = idOf(event.data);
    if (id === undefined) {
      throw new Refusal(400, 'the payment does not name its id');
    }
    return () => bookingPayments.applyFailed(id);
  }
  return () => undefined;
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
