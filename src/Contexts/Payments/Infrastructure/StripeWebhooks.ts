import { createHmac, timingSafeEqual } from 'node:crypto';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IProviderWebhooks, WebhookReading } from '@Contexts/Payments/Application/Ports/IProviderWebhooks';
import { WEBHOOK_TOLERANCE_SECONDS } from '@Contexts/Payments/Infrastructure/HmacWebhookSignatures';
import { amount, child, StripeApi, StripeObject, text } from '@Contexts/Payments/Infrastructure/StripeApi';
import { accountStatus } from '@Contexts/Payments/Infrastructure/StripePaymentProvider';

/**
 * Stripe's webhooks, read into OpenStay's events (docs/brief.md §4.7, ADR 31). A body is Stripe's when `Stripe-Signature` holds a `v1` that is the
 * HMAC-SHA256 of `<t>.<body>` under one of the endpoints' secrets (the platform's and the Connect one's), stamped less than five
 * minutes ago. What it says is worded as OpenStay's commands take it:
 *
 * | Stripe                                                        | OpenStay            |
 * | ------------------------------------------------------------- | ------------------- |
 * | `checkout.session.completed` (paid), `…async_payment_succeeded` | `payment.succeeded` |
 * | `checkout.session.async_payment_failed`, `…expired`           | `payment.failed`    |
 * | `refund.created`/`refund.updated`/`refund.failed`, by status  | `refund.succeeded` / `refund.failed` |
 * | `charge.dispute.created`, `charge.dispute.closed`             | `dispute.created`, `dispute.closed` |
 * | `transfer.created`                                            | `payout.paid`       |
 * | `account.updated`                                             | `account.updated`   |
 *
 * The provider's payment is the Checkout Session: an event about its PaymentIntent is brought back to it, asking Stripe when the
 * event does not say. Every other event is read as nothing to apply.
 */
export class StripeWebhooks implements IProviderWebhooks {
  constructor(
    private readonly secrets: string[],
    private readonly stripe: StripeApi,
  ) {}

  async read(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    now: Date,
  ): Promise<WebhookReading> {
    const header = headers['stripe-signature'];
    if (!this.#verify(rawBody, typeof header === 'string' ? header : undefined, now)) return { outcome: 'refused' };

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return { outcome: 'unreadable' };
    }
    const id = text(body, 'id');
    const type = text(body, 'type');
    const object = child(child(body, 'data'), 'object');
    if (!id || !type || Object.keys(object).length === 0) return { outcome: 'unreadable' };

    try {
      const data = await this.#translate(type, object);
      if (data === 'unavailable')
        return { outcome: 'unavailable', reason: `${type} could not be completed from Stripe` };
      if (!data) return { outcome: 'events', events: [] };
      const event: ProviderEvent = { id, type: data.type, created: amount(body, 'created') ?? 0, data: data.data };
      return { outcome: 'events', events: [event] };
    } catch (error) {
      return { outcome: 'unavailable', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  #verify(rawBody: string, header: string | undefined, now: Date): boolean {
    if (this.secrets.length === 0 || !header) return false;
    let timestamp = NaN;
    const signatures: string[] = [];
    for (const part of header.split(',')) {
      const at = part.indexOf('=');
      if (at <= 0) continue;
      const key = part.slice(0, at).trim();
      const value = part.slice(at + 1).trim();
      if (key === 't') timestamp = Number(value);
      if (key === 'v1') signatures.push(value);
    }
    if (!Number.isInteger(timestamp) || signatures.length === 0) return false;
    if (Math.abs(now.getTime() / 1000 - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return false;

    return this.secrets.some(secret => {
      const wanted = Buffer.from(createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex'));
      return signatures.some(signature => {
        const given = Buffer.from(signature);
        return given.length === wanted.length && timingSafeEqual(given, wanted);
      });
    });
  }

  async #translate(
    type: string,
    object: StripeObject,
  ): Promise<{ type: string; data: Record<string, unknown> } | null | 'unavailable'> {
    switch (type) {
      case 'checkout.session.completed':
        // A payment that settles later (a SEPA debit) completes the session unpaid: its own event says how it ended.
        if (text(object, 'payment_status') !== 'paid') return null;
        return this.#succeeded(object);
      case 'checkout.session.async_payment_succeeded':
        return this.#succeeded(object);
      case 'checkout.session.async_payment_failed':
        return { type: 'payment.failed', data: { id: text(object, 'id'), reason: 'async_payment_failed' } };
      case 'checkout.session.expired':
        return { type: 'payment.failed', data: { id: text(object, 'id'), reason: 'expired' } };

      case 'refund.created':
      case 'refund.updated':
      case 'refund.failed': {
        const status = text(object, 'status');
        const outcome =
          status === 'succeeded'
            ? 'refund.succeeded'
            : status === 'failed' || status === 'canceled'
              ? 'refund.failed'
              : null;
        if (!outcome) return null;
        const metadata = child(object, 'metadata');
        return {
          type: outcome,
          data: {
            id: text(object, 'id'),
            reference: text(metadata, 'reference'),
            amount: amount(object, 'amount'),
            payment: text(metadata, 'payment'),
          },
        };
      }

      case 'charge.dispute.created':
      case 'charge.dispute.closed': {
        const session = await this.#sessionOf(text(object, 'payment_intent'));
        if (session === 'unavailable') return 'unavailable';
        const status = text(object, 'status');
        return {
          type: type === 'charge.dispute.created' ? 'dispute.created' : 'dispute.closed',
          data: {
            id: text(object, 'id'),
            payment: session,
            amount: amount(object, 'amount'),
            outcome: status === 'lost' ? 'lost' : status === 'won' ? 'won' : status,
          },
        };
      }

      case 'transfer.created':
        return {
          type: 'payout.paid',
          data: {
            id: text(object, 'id'),
            amount: amount(object, 'amount'),
            currency: (text(object, 'currency') ?? '').toUpperCase(),
          },
        };

      case 'account.updated':
        return { type: 'account.updated', data: { id: text(object, 'id'), status: accountStatus(object) } };

      default:
        return null;
    }
  }

  /** A paid session as OpenStay's `payment.succeeded`: its amount, and Stripe's fee, read from the charge's balance transaction. */
  async #succeeded(session: StripeObject): Promise<{ type: string; data: Record<string, unknown> } | 'unavailable'> {
    const paymentIntent = text(session, 'payment_intent');
    if (!paymentIntent) return 'unavailable';
    const intent = await this.stripe.get(`/v1/payment_intents/${encodeURIComponent(paymentIntent)}`, {
      expand: ['latest_charge.balance_transaction'],
    });
    if (intent.isFailure()) return 'unavailable';
    // The fee is known once the charge's balance transaction exists; until then the event is sent again.
    const fee = amount(child(child(intent.data, 'latest_charge'), 'balance_transaction'), 'fee');
    if (fee === undefined) return 'unavailable';
    return {
      type: 'payment.succeeded',
      data: { id: text(session, 'id'), amount: amount(session, 'amount_total'), fee },
    };
  }

  /** The Checkout Session a PaymentIntent was paid in: the provider's payment as OpenStay knows it. */
  async #sessionOf(paymentIntent: string | undefined): Promise<string | undefined | 'unavailable'> {
    if (!paymentIntent) return undefined;
    const sessions = await this.stripe.get('/v1/checkout/sessions', { payment_intent: paymentIntent, limit: 1 });
    if (sessions.isFailure()) return 'unavailable';
    const data = sessions.data.data;
    return Array.isArray(data) && data.length > 0 ? text(data[0], 'id') : undefined;
  }
}
