import type { FastifyInstance } from 'fastify';
import { isRecord } from '../listings/listing-description';
import type { PaymentStore } from './payment-store';
import type { PayoutAccountStore } from './payout-account-store';
import type { PayoutStore } from './payout-store';
import type { RefundStore } from './refund-store';
import type { WebhookEventStore } from './webhook-events';
import { verifyWebhookSignature } from './webhook-signature';

/** What a valid event changes: the change itself, or the reason the event is refused, which changes nothing. */
type Reading = { kind: 'change'; change: () => Promise<void> } | { kind: 'refused'; reason: string } | { kind: 'none' };

/**
 * Reads the change `type` with `data` makes. Only the events OpenStay acts on make one: an account's enabling or
 * disabling, a payment's requires action, success or failure, a refund's success or failure, a payout's being paid or
 * failing, and a dispute's being created or closed. The change is made only once it is recorded (see the webhook route), so
 * reading it changes nothing.
 */
function readEvent(
  type: string,
  data: Record<string, unknown>,
  payouts: PayoutAccountStore,
  payments: PaymentStore,
  refunds: RefundStore,
  payoutRecords: PayoutStore,
): Reading {
  if (type === 'account.updated') {
    const { id, status } = data;
    // Only the provider's word that an account is enabled or disabled moves it: pending is where it starts.
    if (typeof id === 'string' && (status === 'enabled' || status === 'disabled')) {
      return { kind: 'change', change: () => payouts.setStatus(id, status) };
    }
    return { kind: 'none' };
  }
  if (type === 'payout.paid' || type === 'payout.failed') {
    const payout = data.id;
    if (typeof payout !== 'string') {
      return { kind: 'refused', reason: 'the payout event names no payout' };
    }
    return {
      kind: 'change',
      change: () =>
        type === 'payout.paid'
          ? payoutRecords.markPaid(payout, new Date().toISOString())
          : payoutRecords.markFailed(payout),
    };
  }
  if (type === 'refund.succeeded' || type === 'refund.failed') {
    const refund = data.id;
    if (typeof refund !== 'string') {
      return { kind: 'refused', reason: 'the refund event names no refund' };
    }
    return {
      kind: 'change',
      change: () =>
        type === 'refund.succeeded'
          ? refunds.markSucceeded(refund, new Date().toISOString())
          : refunds.markFailed(refund),
    };
  }
  if (type === 'dispute.created' || type === 'dispute.closed') {
    const dispute = data.id;
    const payment = data.payment;
    const amount = data.amount;
    if (typeof dispute !== 'string') {
      return { kind: 'refused', reason: 'the dispute event names no dispute' };
    }
    if (typeof payment !== 'string') {
      return { kind: 'refused', reason: 'the dispute event names no payment' };
    }
    // The disputed amount is the provider's, to the cent: an amount that is not a whole number of cents is not recorded.
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
      return { kind: 'refused', reason: 'the disputed amount must be a whole number of cents, more than 0' };
    }
    if (type === 'dispute.created') {
      return {
        kind: 'change',
        change: () => payments.openDispute(dispute, payment, amount, new Date().toISOString()),
      };
    }
    const outcome = data.outcome;
    if (outcome !== 'won' && outcome !== 'lost') {
      return { kind: 'refused', reason: 'the dispute outcome must be won or lost' };
    }
    return {
      kind: 'change',
      change: () => payments.closeDispute(dispute, payment, amount, outcome, new Date().toISOString()),
    };
  }
  if (type !== 'payment.requires_action' && type !== 'payment.succeeded' && type !== 'payment.failed') {
    return { kind: 'none' };
  }
  const id = data.id;
  if (typeof id !== 'string') {
    return { kind: 'refused', reason: 'the payment event names no payment' };
  }
  if (type === 'payment.failed') {
    return { kind: 'change', change: () => payments.markFailed(id) };
  }
  if (type === 'payment.requires_action') {
    // The page the traveller acts at is the provider's: a payment that requires action without one is not recorded.
    const actionUrl = data.actionUrl;
    if (typeof actionUrl !== 'string' || actionUrl === '') {
      return { kind: 'refused', reason: 'the payment event names no action url' };
    }
    return { kind: 'change', change: () => payments.markRequiresAction(id, actionUrl) };
  }
  // The fee is the provider's, to the cent: a fee that is not a whole number of cents is not recorded.
  const fee = data.fee;
  if (typeof fee !== 'number' || !Number.isInteger(fee) || fee < 0) {
    return { kind: 'refused', reason: 'the payment fee must be a whole number of cents' };
  }
  return { kind: 'change', change: () => payments.markSucceeded(id, fee, new Date().toISOString()) };
}

/**
 * Registers the payment provider's webhook on `api`, which is already under the API prefix. A webhook is refused with 400
 * and changes nothing unless its signature is valid under `secret` and it is recent. A valid one is answered 2xx, whether
 * it changes anything or not, except one that cannot be read: it names no event, a payment event names no payment, its
 * fee is not a whole number of cents, or it requires action with no action URL, a refund event names no refund, a payout
 * event names no payout, a dispute event names no dispute or no payment, its amount is not a whole number of cents more
 * than 0, or a closed dispute's outcome is neither `won` nor `lost`.
 *
 * An event is handled once: its id is recorded in the same transaction as its change, so a delivery of it again, whether
 * the provider repeats it or it arrives after a crash while it was handled, changes nothing. The payment moves forward
 * only (see the payment store), so events that arrive out of order cannot undo one another. Before a change is made,
 * `settle` brings the bookings up to date with the time, so a payment that arrives after its booking's deadline finds the
 * booking lapsed, and is refunded.
 */
export async function registerPaymentWebhookRoutes(
  api: FastifyInstance,
  payouts: PayoutAccountStore,
  payments: PaymentStore,
  refunds: RefundStore,
  payoutRecords: PayoutStore,
  events: WebhookEventStore,
  secret: string | undefined,
  settle: () => Promise<void>,
): Promise<void> {
  await api.register(async webhooks => {
    // The body is kept as it was sent, since the signature is over those exact bytes, whatever its content type: the
    // JSON type is named too, since the application's own parser for it would otherwise parse the body first.
    const keepBody = (_request: unknown, body: string, done: (error: null, body: string) => void) => done(null, body);
    webhooks.addContentTypeParser('application/json', { parseAs: 'string' }, keepBody);
    webhooks.addContentTypeParser('*', { parseAs: 'string' }, keepBody);

    webhooks.post('/payments/webhook', async (request, reply) => {
      const raw = typeof request.body === 'string' ? request.body : '';
      if (
        !verifyWebhookSignature(request.headers['provider-signature'] as string | undefined, raw, secret, Date.now())
      ) {
        return reply.code(400).send({ error: 'the webhook signature is not valid' });
      }
      let event: unknown;
      try {
        event = JSON.parse(raw);
      } catch {
        return reply.code(400).send({ error: 'the webhook body must be JSON' });
      }
      // The id is what makes a delivery again recognisable, so an event without one cannot be handled.
      if (!isRecord(event) || typeof event.id !== 'string' || typeof event.type !== 'string') {
        return reply.code(400).send({ error: 'the webhook names no event' });
      }
      const reading = readEvent(
        event.type,
        isRecord(event.data) ? event.data : {},
        payouts,
        payments,
        refunds,
        payoutRecords,
      );
      if (reading.kind === 'refused') {
        return reply.code(400).send({ error: reading.reason });
      }
      const { id, type } = event;
      await events.transaction(async () => {
        // Recorded already: it was handled, so nothing is changed again.
        if (!(await events.keep(id, type))) {
          return;
        }
        if (reading.kind === 'change') {
          await settle();
          await reading.change();
        }
      });
      return reply.code(204).send();
    });
  });
}
