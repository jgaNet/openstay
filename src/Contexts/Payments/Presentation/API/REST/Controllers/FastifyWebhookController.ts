import { FastifyReply, FastifyRequest } from 'fastify';

import { ApplyCardCheckEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyCardCheckEvent/ApplyCardCheckEventEventCommandEvent';
import { ApplyPayoutEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventEventCommandEvent';
import { ApplyPaymentEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventEventCommandEvent';
import { ApplyProviderDonationSubscriptionEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationSubscriptionEvent/ApplyProviderDonationSubscriptionEventEventCommandEvent';
import { ApplyProviderDonationEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationEvent/ApplyProviderDonationEventEventCommandEvent';
import {
  ApplyProviderEventEventCommandEvent,
  ProviderEvent,
} from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IProviderWebhooks } from '@Contexts/Payments/Application/Ports/IProviderWebhooks';

/**
 * The provider's webhooks over HTTP (docs/adr/0031). The webhooks port reads the body into Port Ouvert's events, whatever the
 * provider (docs/brief.md §4.7, ADR 31). A body whose signature does not match is refused with 400 and changes nothing; the events of a valid one
 * are applied in order, and answered 200 once they are applied or ignored. A failure to read or apply one is a 500, so the
 * provider sends it again.
 */
export class FastifyWebhookController {
  #webhooks: IProviderWebhooks;
  #clock: () => Date;

  constructor({ webhooks, clock }: { webhooks: IProviderWebhooks; clock: () => Date }) {
    this.#webhooks = webhooks;
    this.#clock = clock;
  }

  async receive(req: FastifyRequest<{ Body: string }>, reply: FastifyReply) {
    const rawBody = typeof req.body === 'string' ? req.body : '';
    // The signature's age is held to the machine's own time, as the provider stamps it: not Port Ouvert's clock, which an offset moves.
    const reading = await this.#webhooks.read(rawBody, req.headers, this.#clock());
    if (reading.outcome === 'refused') {
      return reply.code(400).send({ message: 'The signature does not match, is missing or is too old' });
    }
    if (reading.outcome === 'unreadable') {
      return reply.code(400).send({ message: 'The body is not an event of the provider' });
    }
    if (reading.outcome === 'unavailable') {
      // The reason (Stripe's refusal, a fee not known yet) is the server's to log: the provider is answered without it.
      req.executionContext.logger?.warn(`A provider webhook could not be read: ${reading.reason}`, {
        traceId: req.executionContext.traceId,
      });
      return reply.code(500).send({ message: 'The event could not be read; the provider will send it again' });
    }

    for (const event of reading.events) {
      const applied = await this.#apply(event, req);
      if (!applied) {
        req.executionContext.logger?.warn(`A provider webhook could not be applied: ${event.type} ${event.id}`, {
          traceId: req.executionContext.traceId,
        });
        return reply.code(500).send({ message: 'The event could not be applied; the provider will send it again' });
      }
    }
    return reply.code(200).send({ received: true });
  }

  /** Applies one event as the commands take it; false when one of them failed, so that the provider sends it again. */
  async #apply(event: ProviderEvent, req: FastifyRequest): Promise<boolean> {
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
        return false;
      }

      // A donation's payment is found by the provider's payment id, and a booking's is not: each webhook is applied to both (feature 80).
      const donation = req.executionContext.eventBus.publish(
        ApplyProviderDonationEventEventCommandEvent.set(event),
        req.executionContext,
      );
      if ((await donation.settled) === false) {
        return false;
      }
    }

    // A month of a monthly donation taken, or its subscription ended, is applied to the subscription it names (ADR 139).
    if (event.type === 'subscription.charged' || event.type === 'subscription.ended') {
      const subscription = req.executionContext.eventBus.publish(
        ApplyProviderDonationSubscriptionEventEventCommandEvent.set(event),
        req.executionContext,
      );
      if ((await subscription.settled) === false) {
        return false;
      }
    }

    // A traveller's card verified, or its page expired, is applied to the card check it names (the free-hosting storm).
    if (event.type === 'card.verified' || event.type === 'card.check.ended') {
      const check = req.executionContext.eventBus.publish(
        ApplyCardCheckEventEventCommandEvent.set(event),
        req.executionContext,
      );
      if ((await check.settled) === false) {
        return false;
      }
    }

    // A payout's webhook is applied to the payout, which records it, before the account command sees the event (ADR 37).
    if (event.type === 'payout.paid' || event.type === 'payout.failed') {
      const payout = req.executionContext.eventBus.publish(
        ApplyPayoutEventEventCommandEvent.set(event),
        req.executionContext,
      );
      if ((await payout.settled) === false) {
        return false;
      }
    }

    const operation = req.executionContext.eventBus.publish(
      ApplyProviderEventEventCommandEvent.set(event),
      req.executionContext,
    );
    return (await operation.settled) !== false;
  }
}
