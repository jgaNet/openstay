import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { BookingPayments } from './booking-payments';
import { PayoutAccounts } from './payout-accounts';
import { PayoutSchedules } from './payout-schedules';
import { Payouts } from './payouts';
import { Receipts } from './receipts';
import { Refunds } from './refunds';
import { WebhookEvents } from './webhook-events';
import { parseProviderEvent, verifyWebhookSignature } from './webhooks';

export async function registerPaymentRoutes(
  server: FastifyInstance,
  accounts: Accounts,
  payoutAccounts: PayoutAccounts,
  payouts: Payouts,
  payoutSchedules: PayoutSchedules,
  bookingPayments: BookingPayments,
  refunds: Refunds,
  receipts: Receipts,
  webhookEvents: WebhookEvents,
  webhookSecret: string | undefined,
): Promise<void> {
  const signIn = (authorization: string | undefined) =>
    signedInAccount(accounts, authorization, 'sign in to manage your payout account');

  server.post('/hosts/me/payout-account', async (request, reply) => {
    const { account, created } = await payoutAccounts.open(await signIn(request.headers.authorization));
    return reply.code(created ? 201 : 200).send(account);
  });

  server.get('/hosts/me/payout-account', async (request, reply) => {
    return reply.code(200).send(await payoutAccounts.read(await signIn(request.headers.authorization)));
  });

  server.get('/hosts/me/payouts', async (request, reply) => {
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to see your payouts');
    return reply.code(200).send(await payouts.list(actor));
  });

  // How the host is paid: each booking as it is due (`daily`, the default), or everything due on a weekday in one payout (`weekly`).
  server.get('/hosts/me/payout-schedule', async (request, reply) => {
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to see your payout schedule');
    return reply.code(200).send(await payoutSchedules.read(actor));
  });

  server.put('/hosts/me/payout-schedule', async (request, reply) => {
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to set your payout schedule');
    return reply.code(200).send(await payoutSchedules.set(actor, request.body));
  });

  server.post('/bookings/:id/pay', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to pay for a booking');
    const { payment, created } = await bookingPayments.pay(actor, id);
    return reply
      .code(created ? 201 : 200)
      .send({ paymentId: payment.id, payUrl: payment.payUrl, actionUrl: payment.actionUrl });
  });

  server.post('/bookings/:id/declare-paid', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to declare a booking paid');
    return reply.code(200).send(await bookingPayments.declarePaid(actor, id));
  });

  server.post('/bookings/:id/refunds', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to refund a booking');
    const refundId = await refunds.refundByHost(actor, id, request.body);
    return reply.code(201).send({ id: refundId });
  });

  server.get('/bookings/:id/refunds', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to see a booking’s refunds');
    return reply.code(200).send(await refunds.listFor(actor, id));
  });

  server.get('/receipts/mine', async (request, reply) => {
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to see your receipts');
    return reply.code(200).send(await receipts.listMine(actor));
  });

  // The webhooks are read as the text they were sent as: the signature is over exactly those bytes, and only then parsed.
  await server.register(async webhooks => {
    // JSON has a parser of its own in Fastify, which an unknown type's catch-all does not replace, so both are set.
    const asText = (_request: unknown, body: string, done: (error: null, body: string) => void) => done(null, body);
    webhooks.addContentTypeParser('application/json', { parseAs: 'string' }, asText);
    webhooks.addContentTypeParser('*', { parseAs: 'string' }, asText);
    webhooks.post('/payments/webhook', async (request, reply) => {
      const body = (request.body as string | undefined) ?? '';
      verifyWebhookSignature(request.headers['provider-signature'] as string | undefined, body, webhookSecret);
      const event = parseProviderEvent(body);
      await webhookEvents.receive(event);
      return reply.code(200).send({ received: true });
    });
  });
}
