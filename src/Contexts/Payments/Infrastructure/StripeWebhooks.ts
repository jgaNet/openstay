import { createHmac, timingSafeEqual } from 'node:crypto';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IProviderWebhooks, WebhookReading } from '@Contexts/Payments/Application/Ports/IProviderWebhooks';
import { WEBHOOK_TOLERANCE_SECONDS } from '@Contexts/Payments/Infrastructure/HmacWebhookSignatures';
import { amount, child, StripeApi, StripeObject, text } from '@Contexts/Payments/Infrastructure/StripeApi';
import { accountStatus } from '@Contexts/Payments/Infrastructure/StripePaymentProvider';

/**
 * Stripe's webhooks, read into Akoste's events (docs/brief.md §4.7, ADR 31). A body is Stripe's when `Stripe-Signature` holds a `v1` that is the
 * HMAC-SHA256 of `<t>.<body>` under one of the endpoints' secrets (the platform's and the Connect one's), stamped less than five
 * minutes ago. What it says is worded as Akoste's commands take it:
 *
 * | Stripe                                                        | Akoste            |
 * | ------------------------------------------------------------- | ------------------- |
 * | `checkout.session.completed` (paid), `…async_payment_succeeded` | `payment.succeeded` |
 * | `charge.updated` once its balance transaction exists           | `payment.succeeded` |
 * | `checkout.session.async_payment_failed`, `…expired`           | `payment.failed`    |
 * | `checkout.session.expired` of a subscription                  | `subscription.ended` |
 * | `refund.created`/`refund.updated`/`refund.failed`, by status  | `refund.succeeded` / `refund.failed` |
 * | `charge.dispute.created`, `charge.dispute.closed`             | `dispute.created`, `dispute.closed` |
 * | `transfer.created`                                            | `payout.paid`       |
 * | `account.updated`                                             | `account.updated`   |
 * | `invoice.paid` of a subscription                              | `subscription.charged` |
 * | `customer.subscription.deleted`                               | `subscription.ended` |
 * | `checkout.session.completed` of a card check (setup mode)      | `card.verified`     |
 * | `checkout.session.expired` of a card check (setup mode)        | `card.check.ended`  |
 *
 * A monthly donation's subscription (ADR 139) is named by the reference its Subscription carries: an invoice paid is one month taken,
 * with Stripe's fee read from its charge's balance transaction; a Checkout Session in subscription mode completing is nothing of its
 * own, since its first invoice says the month.
 *
 * The provider's payment is the Checkout Session: an event about its PaymentIntent is brought back to it, asking Stripe when the
 * event does not say. Every other event is read as nothing to apply.
 *
 * A payment succeeds with Stripe's fee, which its charge's balance transaction says, and Stripe may make that transaction a little
 * after the session completes. A session paid before its fee is known is read as nothing yet, answered 200: the charge's
 * `charge.updated`, sent once the transaction exists, says the payment succeeded with its fee. Applied twice, it is applied once.
 */
/** Why an event could not be read from Stripe yet: said in the reading, so that the server's log tells it, and Stripe sends it again. */
class Unavailable {
  constructor(readonly reason: string) {}
}

/** What Stripe said when it refused, as the client keeps it in the exception's context, or the exception's own message. */
function whyRefused(error: { message: string; context?: unknown }): string {
  const reason = (error.context as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : error.message;
}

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
      if (data instanceof Unavailable) return { outcome: 'unavailable', reason: `${type} ${id}: ${data.reason}` };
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
  ): Promise<{ type: string; data: Record<string, unknown> } | null | Unavailable> {
    switch (type) {
      case 'checkout.session.completed':
        // A monthly donation's first month is said by its first invoice paid, not by its page (ADR 139).
        if (text(object, 'mode') === 'subscription') return null;
        // A card check verified the card, charging nothing (the free-hosting storm).
        if (text(object, 'mode') === 'setup') {
          return {
            type: 'card.verified',
            data: { id: text(object, 'id'), reference: text(child(object, 'metadata'), 'reference') },
          };
        }
        // A payment that settles later (a SEPA debit) completes the session unpaid: its own event says how it ended.
        if (text(object, 'payment_status') !== 'paid') return null;
        return this.#succeeded(object, 'later');
      case 'checkout.session.async_payment_succeeded':
        return this.#succeeded(object, 'later');
      case 'charge.updated':
        return this.#charge(object);
      case 'checkout.session.async_payment_failed':
        return { type: 'payment.failed', data: { id: text(object, 'id'), reason: 'async_payment_failed' } };
      case 'checkout.session.expired':
        // The page of a monthly donation's first month expired unpaid: the subscription never began, and the pledge is given up (ADR 139).
        if (text(object, 'mode') === 'subscription') {
          return {
            type: 'subscription.ended',
            data: {
              subscription: text(object, 'id'),
              reference: text(child(object, 'metadata'), 'reference'),
              reason: 'expired',
            },
          };
        }
        // A card check's page expired unverified (the free-hosting storm).
        if (text(object, 'mode') === 'setup') {
          return {
            type: 'card.check.ended',
            data: {
              id: text(object, 'id'),
              reference: text(child(object, 'metadata'), 'reference'),
              reason: 'expired',
            },
          };
        }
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
        if (session instanceof Unavailable) return session;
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

      case 'invoice.paid':
        return this.#charged(object);

      case 'customer.subscription.deleted':
        return {
          type: 'subscription.ended',
          data: {
            subscription: text(object, 'id'),
            reference: text(child(object, 'metadata'), 'reference'),
            reason: text(child(object, 'cancellation_details'), 'reason') ?? 'unknown',
          },
        };

      default:
        return null;
    }
  }

  /**
   * A paid session as Akoste's `payment.succeeded`: its amount, and Stripe's fee, read from the charge's balance transaction. A fee
   * not known yet is nothing to apply when the charge's `charge.updated` will say it (`later`), else Stripe sends the event again.
   */
  async #succeeded(
    session: StripeObject,
    feeUnknown: 'later' | 'again',
  ): Promise<{ type: string; data: Record<string, unknown> } | null | Unavailable> {
    const paymentIntent = text(session, 'payment_intent');
    if (!paymentIntent) return new Unavailable(`the session ${text(session, 'id')} has no PaymentIntent`);
    const intent = await this.stripe.get(`/v1/payment_intents/${encodeURIComponent(paymentIntent)}`, {
      expand: ['latest_charge.balance_transaction'],
    });
    if (intent.isFailure())
      return new Unavailable(`reading the PaymentIntent ${paymentIntent}: ${whyRefused(intent.error)}`);
    // The fee is known once the charge's balance transaction exists; until then the event is sent again.
    const fee = amount(child(child(intent.data, 'latest_charge'), 'balance_transaction'), 'fee');
    if (fee === undefined) {
      return feeUnknown === 'later'
        ? null
        : new Unavailable(`the fee of the PaymentIntent ${paymentIntent} is not known yet`);
    }
    return {
      type: 'payment.succeeded',
      data: { id: text(session, 'id'), amount: amount(session, 'amount_total'), fee },
    };
  }

  /**
   * An invoice of a subscription paid, as Akoste's `subscription.charged` (ADR 139): the invoice is the month's charge, its reference is
   * the Subscription's, and Stripe's fee is read from its charge's balance transaction. An invoice of nothing, or of no subscription, is
   * nothing to apply.
   */
  async #charged(invoice: StripeObject): Promise<{ type: string; data: Record<string, unknown> } | null | Unavailable> {
    const subscription = text(invoice, 'subscription');
    const paid = amount(invoice, 'amount_paid') ?? 0;
    if (!subscription || paid <= 0) return null;

    let reference = text(child(child(invoice, 'subscription_details'), 'metadata'), 'reference');
    if (!reference) {
      const found = await this.stripe.get(`/v1/subscriptions/${encodeURIComponent(subscription)}`);
      if (found.isFailure())
        return new Unavailable(`reading the subscription ${subscription}: ${whyRefused(found.error)}`);
      reference = text(child(found.data, 'metadata'), 'reference');
    }
    const charge = text(invoice, 'charge');
    if (!charge) return new Unavailable(`the invoice ${text(invoice, 'id')} has no charge`);
    const charged = await this.stripe.get(`/v1/charges/${encodeURIComponent(charge)}`, {
      expand: ['balance_transaction'],
    });
    if (charged.isFailure()) return new Unavailable(`reading the charge ${charge}: ${whyRefused(charged.error)}`);
    // The fee is known once the charge's balance transaction exists; until then the event is sent again.
    const fee = amount(child(charged.data, 'balance_transaction'), 'fee');
    if (fee === undefined) return new Unavailable(`the fee of the charge ${charge} is not known yet`);
    return {
      type: 'subscription.charged',
      data: { id: text(invoice, 'id'), subscription, reference, amount: paid, fee },
    };
  }

  /**
   * A charge whose balance transaction now exists: the payment of the Checkout Session it was paid in succeeded, with its fee. A
   * charge not paid yet, without its transaction, or paid outside a session in payment mode (a deposit, a monthly donation's
   * invoice) is nothing to apply.
   */
  async #charge(charge: StripeObject): Promise<{ type: string; data: Record<string, unknown> } | null | Unavailable> {
    const paymentIntent = text(charge, 'payment_intent');
    if (text(charge, 'status') !== 'succeeded' || !paymentIntent || charge.balance_transaction == null) return null;
    const sessions = await this.stripe.get('/v1/checkout/sessions', { payment_intent: paymentIntent, limit: 1 });
    if (sessions.isFailure()) {
      return new Unavailable(
        `finding the session of the PaymentIntent ${paymentIntent}: ${whyRefused(sessions.error)}`,
      );
    }
    const data = sessions.data.data;
    const session = Array.isArray(data) && data.length > 0 ? (data[0] as StripeObject) : undefined;
    if (!session || text(session, 'mode') !== 'payment' || text(session, 'payment_status') !== 'paid') return null;
    return this.#succeeded(session, 'again');
  }

  /** The Checkout Session a PaymentIntent was paid in: the provider's payment as Akoste knows it. */
  async #sessionOf(paymentIntent: string | undefined): Promise<string | undefined | Unavailable> {
    if (!paymentIntent) return undefined;
    const sessions = await this.stripe.get('/v1/checkout/sessions', { payment_intent: paymentIntent, limit: 1 });
    if (sessions.isFailure()) {
      return new Unavailable(
        `finding the session of the PaymentIntent ${paymentIntent}: ${whyRefused(sessions.error)}`,
      );
    }
    const data = sessions.data.data;
    return Array.isArray(data) && data.length > 0 ? text(data[0], 'id') : undefined;
  }
}
