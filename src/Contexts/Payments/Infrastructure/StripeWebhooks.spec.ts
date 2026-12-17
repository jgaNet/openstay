import { createHmac } from 'node:crypto';

import { StripeApi } from './StripeApi';
import { fakeStripe } from './StripeTesting';
import { StripeWebhooks } from './StripeWebhooks';

const PLATFORM = 'whsec_platform';
const CONNECT = 'whsec_connect';
const now = new Date('2026-12-05T10:00:00Z');
const at = Math.floor(now.getTime() / 1000);

function signed(event: object, secret = PLATFORM, timestamp = at) {
  const body = JSON.stringify(event);
  const v1 = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return { body, headers: { 'stripe-signature': `t=${timestamp},v1=${v1}` } };
}

function webhooksWith(answers: Parameters<typeof fakeStripe>[0] = {}) {
  const stripe = fakeStripe(answers);
  return new StripeWebhooks([PLATFORM, CONNECT], new StripeApi('sk_test_unit', stripe.fetcher));
}

const event = (type: string, object: object) => ({ id: 'evt_1', type, created: at, data: { object } });

describe('StripeWebhooks, the signature', () => {
  const webhooks = webhooksWith();
  const account = event('account.updated', { id: 'acct_1' });

  it("accepts a body signed with the platform's or the Connect endpoint's secret", async () => {
    for (const secret of [PLATFORM, CONNECT]) {
      const { body, headers } = signed(account, secret);
      expect((await webhooks.read(body, headers, now)).outcome).toBe('events');
    }
  });

  it('accepts a header with several v1 (a secret being rolled), one of which matches', async () => {
    const { body, headers } = signed(account);
    const rolled = { 'stripe-signature': `${headers['stripe-signature']},v1=${'0'.repeat(64)}` };
    expect((await webhooks.read(body, rolled, now)).outcome).toBe('events');
  });

  it("refuses another secret, a changed body, a missing header, the generic provider's header, and a stale stamp", async () => {
    const { body, headers } = signed(account);
    expect((await webhooks.read(body, signed(account, 'whsec_other').headers, now)).outcome).toBe('refused');
    expect((await webhooks.read(body.replace('acct_1', 'acct_2'), headers, now)).outcome).toBe('refused');
    expect((await webhooks.read(body, {}, now)).outcome).toBe('refused');
    expect((await webhooks.read(body, { 'provider-signature': headers['stripe-signature'] }, now)).outcome).toBe(
      'refused',
    );
    const stale = signed(account, PLATFORM, at - 301);
    expect((await webhooks.read(stale.body, stale.headers, now)).outcome).toBe('refused');
  });

  it('refuses everything when no secret is configured', async () => {
    const { body, headers } = signed(account);
    const none = new StripeWebhooks([], new StripeApi('sk_test_unit', fakeStripe({}).fetcher));
    expect((await none.read(body, headers, now)).outcome).toBe('refused');
  });
});

describe("StripeWebhooks, Stripe's events in Akoste's words", () => {
  it("reads a paid session as the payment succeeded, with the fee of the charge's balance transaction", async () => {
    const webhooks = webhooksWith({
      'GET /v1/payment_intents/pi_1': { id: 'pi_1', latest_charge: { balance_transaction: { fee: 205 } } },
    });
    const { body, headers } = signed(
      event('checkout.session.completed', {
        id: 'cs_1',
        payment_status: 'paid',
        payment_intent: 'pi_1',
        amount_total: 12000,
      }),
    );

    expect(await webhooks.read(body, headers, now)).toEqual({
      outcome: 'events',
      events: [{ id: 'evt_1', type: 'payment.succeeded', created: at, data: { id: 'cs_1', amount: 12000, fee: 205 } }],
    });
  });

  it("reads nothing yet of a session paid before its fee is known: the charge's update will say it", async () => {
    const webhooks = webhooksWith({ 'GET /v1/payment_intents/pi_1': { id: 'pi_1', latest_charge: 'ch_1' } });
    for (const type of ['checkout.session.completed', 'checkout.session.async_payment_succeeded']) {
      const { body, headers } = signed(
        event(type, { id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1', amount_total: 1 }),
      );
      expect(await webhooks.read(body, headers, now)).toEqual({ outcome: 'events', events: [] });
    }
  });

  it("reads a charge's update, once its balance transaction exists, as the payment of its session succeeded with the fee", async () => {
    const webhooks = webhooksWith({
      'GET /v1/checkout/sessions': {
        data: [{ id: 'cs_1', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_1', amount_total: 100 }],
      },
      'GET /v1/payment_intents/pi_1': { id: 'pi_1', latest_charge: { balance_transaction: { fee: 28 } } },
    });
    const { body, headers } = signed(
      event('charge.updated', {
        id: 'ch_1',
        status: 'succeeded',
        payment_intent: 'pi_1',
        balance_transaction: 'txn_1',
      }),
    );
    expect(await webhooks.read(body, headers, now)).toEqual({
      outcome: 'events',
      events: [{ id: 'evt_1', type: 'payment.succeeded', created: at, data: { id: 'cs_1', amount: 100, fee: 28 } }],
    });
  });

  it("reads nothing of a charge's update without its balance transaction, not succeeded, or paid outside a session", async () => {
    const webhooks = webhooksWith({
      'GET /v1/checkout/sessions': (request: { params: URLSearchParams }) => ({
        data:
          request.params.get('payment_intent') === 'pi_sub'
            ? [{ id: 'cs_s', mode: 'subscription', payment_status: 'paid' }]
            : [],
      }),
    });
    const charges = [
      { id: 'ch_1', status: 'succeeded', payment_intent: 'pi_1', balance_transaction: null },
      { id: 'ch_2', status: 'pending', payment_intent: 'pi_1', balance_transaction: 'txn_2' },
      { id: 'ch_3', status: 'succeeded', payment_intent: 'pi_deposit', balance_transaction: 'txn_3' },
      { id: 'ch_4', status: 'succeeded', payment_intent: 'pi_sub', balance_transaction: 'txn_4' },
    ];
    for (const charge of charges) {
      const { body, headers } = signed(event('charge.updated', charge));
      expect(await webhooks.read(body, headers, now)).toEqual({ outcome: 'events', events: [] });
    }
  });

  it("is unavailable, to be sent again, when a charge's update finds its fee still unknown", async () => {
    const webhooks = webhooksWith({
      'GET /v1/checkout/sessions': {
        data: [{ id: 'cs_1', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_1' }],
      },
      'GET /v1/payment_intents/pi_1': { id: 'pi_1', latest_charge: 'ch_1' },
    });
    const { body, headers } = signed(
      event('charge.updated', {
        id: 'ch_1',
        status: 'succeeded',
        payment_intent: 'pi_1',
        balance_transaction: 'txn_1',
      }),
    );
    expect(await webhooks.read(body, headers, now)).toEqual({
      outcome: 'unavailable',
      reason: 'charge.updated evt_1: the fee of the PaymentIntent pi_1 is not known yet',
    });
  });

  it("is unavailable, to be sent again, when Stripe refuses to answer the PaymentIntent, and says Stripe's refusal", async () => {
    const webhooks = webhooksWith();
    const { body, headers } = signed(
      event('checkout.session.completed', {
        id: 'cs_1',
        payment_intent: 'pi_9',
        payment_status: 'paid',
        amount_total: 1,
      }),
    );
    expect(await webhooks.read(body, headers, now)).toEqual({
      outcome: 'unavailable',
      reason: 'checkout.session.completed evt_1: reading the PaymentIntent pi_9: Stripe answered 404: No such object',
    });
  });

  it('reads nothing of a session completed unpaid, and a failed or expired one as the payment failed', async () => {
    const webhooks = webhooksWith();
    const unpaid = signed(event('checkout.session.completed', { id: 'cs_1', payment_status: 'unpaid' }));
    expect(await webhooks.read(unpaid.body, unpaid.headers, now)).toEqual({ outcome: 'events', events: [] });

    const failed = signed(event('checkout.session.async_payment_failed', { id: 'cs_1' }));
    const expired = signed(event('checkout.session.expired', { id: 'cs_2' }));
    expect(await webhooks.read(failed.body, failed.headers, now)).toMatchObject({
      events: [{ type: 'payment.failed', data: { id: 'cs_1', reason: 'async_payment_failed' } }],
    });
    expect(await webhooks.read(expired.body, expired.headers, now)).toMatchObject({
      events: [{ type: 'payment.failed', data: { id: 'cs_2', reason: 'expired' } }],
    });
  });

  it('reads the expired page of a monthly donation’s first month as its subscription ended, under its pledge (ADR 139)', async () => {
    const webhooks = webhooksWith();
    const expired = signed(
      event('checkout.session.expired', {
        id: 'cs_3',
        mode: 'subscription',
        metadata: { reference: 'monthly-donation:md_1' },
      }),
    );
    expect(await webhooks.read(expired.body, expired.headers, now)).toMatchObject({
      events: [
        {
          type: 'subscription.ended',
          data: { subscription: 'cs_3', reference: 'monthly-donation:md_1', reason: 'expired' },
        },
      ],
    });
  });

  it('reads a card check’s session completed as the card verified, and expired as the check ended (the free-hosting storm)', async () => {
    const webhooks = webhooksWith();
    const session = (type: string) =>
      signed(
        event(type, {
          id: 'cs_setup_1',
          mode: 'setup',
          payment_status: 'no_payment_required',
          metadata: { reference: 'card-check:acc_1' },
        }),
      );
    const verified = session('checkout.session.completed');
    expect(await webhooks.read(verified.body, verified.headers, now)).toMatchObject({
      events: [{ type: 'card.verified', data: { id: 'cs_setup_1', reference: 'card-check:acc_1' } }],
    });
    const expired = session('checkout.session.expired');
    expect(await webhooks.read(expired.body, expired.headers, now)).toMatchObject({
      events: [
        { type: 'card.check.ended', data: { id: 'cs_setup_1', reference: 'card-check:acc_1', reason: 'expired' } },
      ],
    });
  });

  it('reads a refund by its status, with the booking and the session it carries', async () => {
    const webhooks = webhooksWith();
    const refund = (type: string, status: string) =>
      signed(event(type, { id: 're_1', status, amount: 4000, metadata: { reference: 'bk_1', payment: 'cs_1' } }));

    const made = refund('refund.created', 'succeeded');
    expect(await webhooks.read(made.body, made.headers, now)).toMatchObject({
      events: [{ type: 'refund.succeeded', data: { id: 're_1', reference: 'bk_1', amount: 4000, payment: 'cs_1' } }],
    });
    const failed = refund('refund.failed', 'failed');
    expect(await webhooks.read(failed.body, failed.headers, now)).toMatchObject({
      events: [{ type: 'refund.failed' }],
    });
    const pending = refund('refund.created', 'pending');
    expect(await webhooks.read(pending.body, pending.headers, now)).toEqual({ outcome: 'events', events: [] });
  });

  it('reads a dispute about the session its PaymentIntent was paid in', async () => {
    const webhooks = webhooksWith({ 'GET /v1/checkout/sessions': { data: [{ id: 'cs_1' }] } });
    const opened = signed(
      event('charge.dispute.created', { id: 'du_1', payment_intent: 'pi_1', amount: 12000, status: 'needs_response' }),
    );
    const lost = signed(
      event('charge.dispute.closed', { id: 'du_1', payment_intent: 'pi_1', amount: 12000, status: 'lost' }),
    );

    expect(await webhooks.read(opened.body, opened.headers, now)).toMatchObject({
      events: [{ type: 'dispute.created', data: { id: 'du_1', payment: 'cs_1', amount: 12000 } }],
    });
    expect(await webhooks.read(lost.body, lost.headers, now)).toMatchObject({
      events: [{ type: 'dispute.closed', data: { outcome: 'lost' } }],
    });
  });

  it("reads a transfer as the host's payout paid, and an account's state as enabled once it can be paid", async () => {
    const webhooks = webhooksWith();
    const transfer = signed(event('transfer.created', { id: 'tr_1', amount: 9000, currency: 'eur' }));
    const account = signed(
      event('account.updated', {
        id: 'acct_1',
        charges_enabled: false,
        payouts_enabled: true,
        capabilities: { transfers: 'active' },
      }),
    );

    expect(await webhooks.read(transfer.body, transfer.headers, now)).toMatchObject({
      events: [{ type: 'payout.paid', data: { id: 'tr_1', amount: 9000, currency: 'EUR' } }],
    });
    expect(await webhooks.read(account.body, account.headers, now)).toMatchObject({
      events: [{ type: 'account.updated', data: { id: 'acct_1', status: 'enabled' } }],
    });
  });

  it("reads Stripe's own payout to a bank, and any event Akoste does not follow, as nothing to apply", async () => {
    const webhooks = webhooksWith();
    for (const type of ['payout.paid', 'charge.succeeded', 'customer.created']) {
      const { body, headers } = signed(event(type, { id: 'po_1', amount: 1 }));
      expect(await webhooks.read(body, headers, now)).toEqual({ outcome: 'events', events: [] });
    }
  });

  it('reads a signed body that is not an event as unreadable', async () => {
    const webhooks = webhooksWith();
    const body = '{"hello":"world"}';
    const v1 = createHmac('sha256', PLATFORM).update(`${at}.${body}`).digest('hex');
    expect((await webhooks.read(body, { 'stripe-signature': `t=${at},v1=${v1}` }, now)).outcome).toBe('unreadable');
  });
});
