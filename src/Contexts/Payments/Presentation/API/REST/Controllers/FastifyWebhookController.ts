import { FastifyReply, FastifyRequest } from 'fastify';

import { ApplyPayoutEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventEventCommandEvent';
import { ApplyPaymentEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventEventCommandEvent';
import { ApplyProviderDonationEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationEvent/ApplyProviderDonationEventEventCommandEvent';
import {
  ApplyProviderEventEventCommandEvent,
  ProviderEvent,
} from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IWebhookSignatures } from '@Contexts/Payments/Application/Ports/IWebhookSignatures';

/**
 * The provider's webhooks over HTTP (docs/adr/0031). A body whose signature does not match is refused with 400 and changes
 * nothing; a valid one is applied, and answered 200 once it is applied or ignored. A failure to apply it is a 500, so the
 * provider sends it again.
 */
export class FastifyWebhookController {
  #signatures: IWebhookSignatures;

  constructor({ signatures }: { signatures: IWebhookSignatures }) {
    this.#signatures = signatures;
  }

  async receive(req: FastifyRequest<{ Body: string }>, reply: FastifyReply) {
    const rawBody = typeof req.body === 'string' ? req.body : '';
    const signature = req.headers['provider-signature'];
    if (!this.#signatures.verify(rawBody, typeof signature === 'string' ? signature : undefined, new Date())) {
      return reply.code(400).send({ message: 'The signature does not match, is missing or is too old' });
    }

    const event = parseProviderEvent(rawBody);
    if (!event) return reply.code(400).send({ message: 'The body is not an event of the provider' });

    // A payment's, a refund's or a dispute's webhook is applied to the payment first, which records it; the account command then finds it applied.
    if (
      event.type === 'payment.requires_action' ||
      event.type === 'payment.succeeded' ||
      event.type === 'payment.failed' ||
      event.type === 'refund.succeeded' ||
      event.type === 'refund.failed' ||
      event.type === 'dispute.created' ||
      event.type === 'dispute.closed'
    ) {
      const payment = req.executionContext.eventBus.publish(
        ApplyPaymentEventEventCommandEvent.set(event),
        req.executionContext,
      );
      if ((await payment.settled) === false) {
        return reply.code(500).send({ message: 'The event could not be applied; the provider will send it again' });
      }

      // A donation's payment is found by the provider's payment id, and a booking's is not: each webhook is applied to both (feature 80).
      const donation = req.executionContext.eventBus.publish(
        ApplyProviderDonationEventEventCommandEvent.set(event),
        req.executionContext,
      );
      if ((await donation.settled) === false) {
        return reply.code(500).send({ message: 'The event could not be applied; the provider will send it again' });
      }
    }

    // A payout's webhook is applied to the payout, which records it, before the account command sees the event (ADR 37).
    if (event.type === 'payout.paid' || event.type === 'payout.failed') {
      const payout = req.executionContext.eventBus.publish(
        ApplyPayoutEventEventCommandEvent.set(event),
        req.executionContext,
      );
      if ((await payout.settled) === false) {
        return reply.code(500).send({ message: 'The event could not be applied; the provider will send it again' });
      }
    }

    const operation = req.executionContext.eventBus.publish(
      ApplyProviderEventEventCommandEvent.set(event),
      req.executionContext,
    );
    const applied = await operation.settled;
    if (applied === false) {
      return reply.code(500).send({ message: 'The event could not be applied; the provider will send it again' });
    }
    return reply.code(200).send({ received: true });
  }
}

/** The body as the provider words an event: an id, a type and the object it is about. Anything else is not an event. */
function parseProviderEvent(rawBody: string): ProviderEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;

  const { id, type, created, data } = body as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof type !== 'string') return null;
  if (typeof data !== 'object' || data === null) return null;
  return { id, type, created: Number(created), data: data as Record<string, unknown> };
}
