import { encode, STRIPE_API_VERSION, StripeApi } from './StripeApi';
import { accountStatus, movementsOf, StripePaymentProvider } from './StripePaymentProvider';
import { fakeStripe, SentRequest, StripeRefusal } from './StripeTesting';

const options = {
  checkoutReturnUrl: 'https://akoste.test/bookings/{reference}',
  onboardingReturnUrl: 'https://akoste.test/',
  cardCheckReturnUrl: 'https://akoste.test{path}',
  feePercent: 1.5,
  feeFixed: 25,
};

function providerWith(answers: Parameters<typeof fakeStripe>[0]) {
  const stripe = fakeStripe(answers);
  return {
    provider: new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), options),
    sent: stripe.sent,
  };
}

describe('encode, Stripe form encoding', () => {
  it('nests objects and arrays as Stripe reads them, and leaves undefined out', () => {
    const form = encode({ a: 1, b: { c: 'x y' }, d: [{ e: 2 }], f: ['g', 'h'], i: undefined });
    expect(decodeURIComponent(form)).toBe('a=1&b[c]=x y&d[0][e]=2&f[0]=g&f[1]=h');
  });
});

describe('StripePaymentProvider', () => {
  it("reads and writes every request at the pinned version, not at the account's default", async () => {
    const stripe = fakeStripe({ 'GET /v1/balance': { object: 'balance' } });
    const api = new StripeApi('sk_test_unit', stripe.fetcher);

    await api.get('/v1/balance');
    await api.post('/v1/refunds', { amount: 1 }, 'key-1');

    expect(stripe.sent.map(request => request.version)).toEqual([STRIPE_API_VERSION, STRIPE_API_VERSION]);
    expect(STRIPE_API_VERSION).toBe('2024-06-20');
  });

  it('opens an Express account able to receive transfers, card payments asked beside, and answers its onboarding link, pending', async () => {
    const { provider, sent } = providerWith({
      'POST /v1/accounts': { id: 'acct_1', charges_enabled: false, payouts_enabled: false },
      'POST /v1/account_links': { url: 'https://connect.stripe.com/setup/e/acct_1' },
    });

    const opened = await provider.openAccount({ reference: 'acc_9', idempotencyKey: 'key-1' });

    expect(opened.isSuccess()).toBe(true);
    expect(opened.data).toEqual({
      id: 'acct_1',
      status: 'pending',
      onboardingUrl: 'https://connect.stripe.com/setup/e/acct_1',
    });
    expect(sent[0].params.get('type')).toBe('express');
    expect(sent[0].params.get('capabilities[transfers][requested]')).toBe('true');
    expect(sent[0].params.get('capabilities[card_payments][requested]')).toBe('true');
    expect(sent[0].params.get('metadata[reference]')).toBe('acc_9');
    expect(sent[0].idempotencyKey).toBe('key-1');
    expect(sent[1].params.get('account')).toBe('acct_1');
  });

  it('opens the account once the platform is verified, though Stripe keeps the refusal it answered before under the key', async () => {
    let verified = false;
    const stripe = fakeStripe(
      {
        'POST /v1/accounts': () =>
          verified
            ? { id: 'acct_1', charges_enabled: false, payouts_enabled: false }
            : new StripeRefusal('You must verify your identity to use Connect and create live connected accounts.'),
        'POST /v1/account_links': { url: 'https://connect.stripe.com/setup/e/acct_1' },
      },
      { idempotency: true },
    );
    const provider = new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), options);

    const refused = await provider.openAccount({ reference: 'acc_9', idempotencyKey: 'payout-account:acc_9' });
    expect(JSON.stringify(refused.error?.context)).toContain('verify your identity');

    verified = true;
    const opened = await provider.openAccount({ reference: 'acc_9', idempotencyKey: 'payout-account:acc_9' });

    expect(opened.data?.id).toBe('acct_1');
    expect(
      stripe.sent.filter(request => request.path === '/v1/accounts').map(request => request.idempotencyKey),
    ).toEqual(['payout-account:acc_9', 'payout-account:acc_9', 'payout-account:acc_9:2']);
  });

  it('opens the account under the next key when Stripe holds the key for the account asked before with transfers alone', async () => {
    const stripe = fakeStripe(
      {
        'POST /v1/accounts': (request: SentRequest) =>
          request.params.has('capabilities[card_payments][requested]')
            ? { id: 'acct_1', charges_enabled: false, payouts_enabled: false }
            : new StripeRefusal(
                'Your platform needs approval for accounts to have requested the `transfers` capability…',
              ),
        'POST /v1/account_links': { url: 'https://connect.stripe.com/setup/e/acct_1' },
      },
      { idempotency: true },
    );
    const api = new StripeApi('sk_test_unit', stripe.fetcher);
    await api.post(
      '/v1/accounts',
      { type: 'express', capabilities: { transfers: { requested: true } }, metadata: { reference: 'acc_9' } },
      'payout-account:acc_9',
    );

    const opened = await new StripePaymentProvider(api, options).openAccount({
      reference: 'acc_9',
      idempotencyKey: 'payout-account:acc_9',
    });

    expect(opened.data?.id).toBe('acct_1');
    expect(
      stripe.sent.filter(request => request.path === '/v1/accounts').map(request => request.idempotencyKey),
    ).toEqual(['payout-account:acc_9', 'payout-account:acc_9', 'payout-account:acc_9:2']);
  });

  it('never opens a second account: a key that succeeded after a refusal is answered again as it succeeded', async () => {
    let calls = 0;
    const stripe = fakeStripe(
      {
        'POST /v1/accounts': () =>
          ++calls === 1 ? new StripeRefusal('not yet') : { id: `acct_${calls}`, charges_enabled: false },
        'POST /v1/account_links': { url: 'https://connect.stripe.com/setup/e/acct' },
      },
      { idempotency: true },
    );
    const provider = new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), options);

    await provider.openAccount({ reference: 'acc_9', idempotencyKey: 'k' });
    const first = await provider.openAccount({ reference: 'acc_9', idempotencyKey: 'k' });
    const again = await provider.openAccount({ reference: 'acc_9', idempotencyKey: 'k' });

    expect(first.data?.id).toBe('acct_2');
    expect(again.data?.id).toBe('acct_2');
    expect(calls).toBe(2);
  });

  it('answers a refusal Stripe keeps replaying as a refusal, after a bounded walk of keys', async () => {
    const stripe = fakeStripe({ 'POST /v1/refunds': new StripeRefusal('no') }, { idempotency: true });
    const api = new StripeApi('sk_test_unit', stripe.fetcher);

    for (let i = 0; i < 12; i++) await api.post('/v1/refunds', { amount: 1 }, 'k');
    const last = await api.post('/v1/refunds', { amount: 1 }, 'k');

    expect(last.isFailure()).toBe(true);
    expect(stripe.sent.at(-1)?.idempotencyKey).toBe('k:10');
  });

  it("asks a new onboarding link of the account each time, Stripe's serving once", async () => {
    const { provider, sent } = providerWith({
      'POST /v1/account_links': { url: 'https://connect.stripe.com/setup/e/acct_1/again' },
    });

    const link = await provider.onboardingLink({ account: 'acct_1' });

    expect(link.isSuccess()).toBe(true);
    expect(link.data).toBe('https://connect.stripe.com/setup/e/acct_1/again');
    expect(sent[0].params.get('account')).toBe('acct_1');
    expect(sent[0].params.get('type')).toBe('account_onboarding');
    expect(sent[0].params.get('refresh_url')).toBe(options.onboardingReturnUrl);
  });

  it("opens the Payouts page's embedded components in an Account Session of the host's account", async () => {
    const stripe = fakeStripe({
      'POST /v1/account_sessions': {
        client_secret: 'accs_secret_1',
        expires_at: 1765500000,
        components: { account_onboarding: { enabled: true }, payouts: { enabled: true }, payments: { enabled: false } },
      },
    });
    const provider = new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), {
      ...options,
      publishableKey: 'pk_test_1',
    });

    const session = await provider.payoutSession({ account: 'acct_1' });

    expect(session.data).toEqual({
      kind: 'embedded',
      publishableKey: 'pk_test_1',
      clientSecret: 'accs_secret_1',
      expiresAt: new Date(1765500000 * 1000).toISOString(),
      components: ['account_onboarding', 'payouts'],
    });
    expect(stripe.sent[0].params.get('account')).toBe('acct_1');
    expect(stripe.sent[0].params.get('components[account_onboarding][enabled]')).toBe('true');
    expect(stripe.sent[0].params.get('components[account_management][features][external_account_collection]')).toBe(
      'true',
    );
    expect(stripe.sent[0].params.get('components[payouts][enabled]')).toBe('true');
    expect(stripe.sent[0].params.get('components[notification_banner][enabled]')).toBe('true');
  });

  it('asks the onboarding alone when Stripe refuses the full set of components', async () => {
    const stripe = fakeStripe({
      'POST /v1/account_sessions': (request: SentRequest) =>
        request.params.has('components[payouts][enabled]')
          ? new StripeRefusal('payouts is not available for this account')
          : {
              client_secret: 'accs_secret_2',
              expires_at: 1765500000,
              components: { account_onboarding: { enabled: true } },
            },
    });
    const provider = new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), {
      ...options,
      publishableKey: 'pk_test_1',
    });

    const session = await provider.payoutSession({ account: 'acct_1' });

    expect(session.data).toMatchObject({ kind: 'embedded', components: ['account_onboarding'] });
    expect(stripe.sent).toHaveLength(2);
  });

  it('gives the onboarding link when no publishable key lets the page load the components', async () => {
    const { provider, sent } = providerWith({
      'POST /v1/account_links': { url: 'https://connect.stripe.com/setup/e/acct_1' },
    });

    const session = await provider.payoutSession({ account: 'acct_1' });

    expect(session.data).toEqual({ kind: 'link', url: 'https://connect.stripe.com/setup/e/acct_1' });
    expect(sent.map(request => request.path)).toEqual(['/v1/account_links']);
  });

  it('asks a payment as a Checkout Session for the booking, which waits for the traveller on its page', async () => {
    const { provider, sent } = providerWith({
      'POST /v1/checkout/sessions': {
        id: 'cs_1',
        amount_total: 12000,
        currency: 'eur',
        status: 'open',
        url: 'https://checkout.stripe.com/c/pay/cs_1',
        metadata: { reference: 'bk_1' },
      },
    });

    const created = await provider.createPayment({
      amount: 12000,
      currency: 'EUR',
      reference: 'bk_1',
      idempotencyKey: 'key-2',
    });

    expect(created.data).toEqual({
      id: 'cs_1',
      amount: 12000,
      currency: 'EUR',
      reference: 'bk_1',
      status: 'requires_payment',
      payUrl: 'https://checkout.stripe.com/c/pay/cs_1',
    });
    const params = sent[0].params;
    expect(params.get('mode')).toBe('payment');
    expect(params.get('line_items[0][price_data][unit_amount]')).toBe('12000');
    expect(params.get('line_items[0][price_data][currency]')).toBe('eur');
    expect(params.get('payment_intent_data[metadata][reference]')).toBe('bk_1');
    expect(params.get('payment_intent_data[transfer_group]')).toBe('bk_1');
    expect(params.get('success_url')).toBe('https://akoste.test/bookings/bk_1');
    expect(sent[0].idempotencyKey).toBe('key-2');
  });

  it("closes a booking's Checkout page an hour after it opened, on the machine's time, so that a payment left there fails", async () => {
    const stripe = fakeStripe({
      'POST /v1/checkout/sessions': {
        id: 'cs_ttl',
        amount_total: 100,
        currency: 'eur',
        status: 'open',
        url: 'https://x',
      },
    });
    const opened = new Date('2026-12-16T20:46:12.000Z');
    const provider = new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), {
      ...options,
      machineClock: () => opened,
    });

    await provider.createPayment({ amount: 100, currency: 'EUR', reference: 'bk_ttl', idempotencyKey: 'key-ttl' });

    expect(stripe.sent[0].params.get('expires_at')).toBe(String(Math.floor(opened.getTime() / 1000) + 3600));
  });

  it('verifies a card as a Checkout Session in setup mode, which charges nothing (the free-hosting storm)', async () => {
    const { provider, sent } = providerWith({
      'POST /v1/checkout/sessions': {
        id: 'cs_setup_1',
        status: 'open',
        url: 'https://checkout.stripe.com/c/setup/cs_setup_1',
      },
    });

    const created = await provider.createCardCheck({
      reference: 'card-check:acc_1',
      idempotencyKey: 'card-check:acc_1:1',
      returnPath: '/listing/?id=l1',
    });

    expect(created.data).toEqual({
      id: 'cs_setup_1',
      status: 'open',
      checkUrl: 'https://checkout.stripe.com/c/setup/cs_setup_1',
    });
    const params = sent[0].params;
    expect(params.get('mode')).toBe('setup');
    expect(params.get('payment_method_types[0]')).toBe('card');
    expect(params.has('line_items[0][price_data][unit_amount]')).toBe(false);
    expect(params.get('setup_intent_data[metadata][reference]')).toBe('card-check:acc_1');
    expect(params.get('success_url')).toBe('https://akoste.test/listing/?id=l1');
    expect(sent[0].idempotencyKey).toBe('card-check:acc_1:1');
  });

  it("refunds the session's PaymentIntent and names the session, pending even when Stripe made it at once", async () => {
    const { provider, sent } = providerWith({
      'GET /v1/checkout/sessions/cs_1': { id: 'cs_1', payment_intent: 'pi_1' },
      'POST /v1/refunds': {
        id: 're_1',
        amount: 4000,
        currency: 'eur',
        status: 'succeeded',
        metadata: { reference: 'bk_1', payment: 'cs_1' },
      },
    });

    const refunded = await provider.refund({
      payment: 'cs_1',
      amount: 4000,
      currency: 'EUR',
      reference: 'bk_1',
      idempotencyKey: 'key-3',
    });

    expect(refunded.data).toEqual({
      id: 're_1',
      payment: 'cs_1',
      amount: 4000,
      currency: 'EUR',
      reference: 'bk_1',
      status: 'pending',
    });
    expect(sent[1].params.get('payment_intent')).toBe('pi_1');
    expect(sent[1].params.get('metadata[payment]')).toBe('cs_1');
  });

  it('refuses to refund a session that was never paid, as the provider failing', async () => {
    const { provider } = providerWith({ 'GET /v1/checkout/sessions/cs_2': { id: 'cs_2', payment_intent: null } });

    const refunded = await provider.refund({
      payment: 'cs_2',
      amount: 1,
      currency: 'EUR',
      reference: 'bk_2',
      idempotencyKey: 'k',
    });

    expect(refunded.isFailure()).toBe(true);
    expect(refunded.error?.type).toBe('PaymentProviderUnavailable');
  });

  it("pays a host by a transfer to their connected account, from the booking's charge when there is one", async () => {
    const { provider, sent } = providerWith({
      'GET /v1/payment_intents/search': { data: [{ id: 'pi_1', latest_charge: 'ch_1' }] },
      'POST /v1/transfers': {
        id: 'tr_1',
        destination: 'acct_1',
        amount: 9000,
        currency: 'eur',
        metadata: { reference: 'bk_1' },
      },
    });

    const paid = await provider.payout({
      account: 'acct_1',
      amount: 9000,
      currency: 'EUR',
      reference: 'bk_1',
      idempotencyKey: 'key-4',
    });

    expect(paid.data).toEqual({
      id: 'tr_1',
      account: 'acct_1',
      amount: 9000,
      currency: 'EUR',
      reference: 'bk_1',
      status: 'pending',
    });
    const transfer = sent.find(request => request.path === '/v1/transfers')!;
    expect(transfer.params.get('source_transaction')).toBe('ch_1');
    expect(transfer.params.get('transfer_group')).toBe('bk_1');
    expect(transfer.idempotencyKey).toBe('key-4');
  });

  it('gives the configured fee schedule: a share of the amount and a fixed part', async () => {
    const { provider, sent } = providerWith({});
    expect((await provider.fee({ amount: 10000, currency: 'EUR' })).data).toBe(175);
    expect(sent).toHaveLength(0);
  });

  it('is a failed Result when Stripe refuses, never a throw', async () => {
    const { provider } = providerWith({});
    const created = await provider.createPayment({ amount: 1, currency: 'EUR', reference: 'bk', idempotencyKey: 'k' });
    expect(created.isFailure()).toBe(true);
    expect(created.error?.type).toBe('PaymentProviderUnavailable');
  });

  it("reads a day's balance transactions page by page, a dispute's booking from its charge", async () => {
    const { provider, sent } = providerWith({
      'GET /v1/balance_transactions': (request: { params: URLSearchParams }) =>
        request.params.get('starting_after')
          ? {
              has_more: false,
              data: [
                {
                  id: 'txn_3',
                  type: 'adjustment',
                  amount: -12000,
                  currency: 'eur',
                  created: 1,
                  source: { id: 'du_1', object: 'dispute', charge: 'ch_1' },
                },
              ],
            }
          : {
              has_more: true,
              data: [
                {
                  id: 'txn_1',
                  type: 'charge',
                  amount: 12000,
                  fee: 205,
                  currency: 'eur',
                  created: 1,
                  source: { id: 'ch_1', transfer_group: 'bk_1' },
                },
              ],
            },
      'GET /v1/charges/ch_1': { id: 'ch_1', transfer_group: 'bk_1' },
    });

    const day = await provider.transactions({ date: '2026-12-05' });

    expect(day.data?.map(({ type, amount, reference }) => ({ type, amount, reference }))).toEqual([
      { type: 'charge', amount: 12000, reference: 'bk_1' },
      { type: 'fee', amount: -205, reference: 'bk_1' },
      { type: 'dispute', amount: -12000, reference: 'bk_1' },
    ]);
    expect(sent[0].params.get('created[gte]')).toBe(String(Date.parse('2026-12-05T00:00:00Z') / 1000));
    expect(sent[0].params.get('expand[0]')).toBe('data.source');
  });
});

describe('movementsOf', () => {
  it('reads a month of a monthly donation by the pledge its invoice’s subscription carries (ADR 139)', () => {
    const month = movementsOf(
      {
        id: 'txn_m',
        type: 'charge',
        amount: 1000,
        fee: 40,
        currency: 'eur',
        created: 1,
        source: { id: 'ch_m', object: 'charge', invoice: 'in_1' },
      },
      undefined,
      { id: 'in_1', subscription_details: { metadata: { reference: 'monthly-donation:md_1' } } },
    );

    expect(month).toEqual([
      expect.objectContaining({ type: 'charge', amount: 1000, reference: 'monthly-donation:md_1' }),
      expect.objectContaining({ type: 'fee', amount: -40, reference: 'monthly-donation:md_1' }),
    ]);
  });

  it('reads a refund and a transfer by the booking they carry, and leaves out what Akoste did not make', () => {
    const refund = movementsOf({
      id: 'txn_r',
      type: 'refund',
      amount: -4000,
      currency: 'eur',
      created: 1,
      source: { id: 're_1', metadata: { reference: 'bk_1' } },
    });
    const transfer = movementsOf({
      id: 'txn_t',
      type: 'transfer',
      amount: -9000,
      currency: 'eur',
      created: 1,
      source: { id: 'tr_1', transfer_group: 'bk_1' },
    });
    const stranger = movementsOf({ id: 'txn_x', type: 'charge', amount: 100, created: 1, source: { id: 'ch_x' } });
    const stripeFee = movementsOf({ id: 'txn_s', type: 'stripe_fee', amount: -100, created: 1, source: null });

    expect(refund).toEqual([
      expect.objectContaining({ type: 'refund', amount: -4000, reference: 'bk_1', currency: 'EUR' }),
    ]);
    expect(transfer).toEqual([expect.objectContaining({ type: 'payout', amount: -9000, reference: 'bk_1' })]);
    expect(stranger).toEqual([]);
    expect(stripeFee).toEqual([]);
  });
});

describe('accountStatus', () => {
  it('is enabled once its transfers capability is active and its payouts are, disabled when Stripe rejected it, pending otherwise', () => {
    expect(accountStatus({ capabilities: { transfers: 'active' }, payouts_enabled: true })).toBe('enabled');
    expect(accountStatus({ requirements: { disabled_reason: 'rejected.fraud' } })).toBe('disabled');
    expect(accountStatus({ capabilities: { transfers: 'active' }, payouts_enabled: false })).toBe('pending');
    expect(accountStatus({ capabilities: { transfers: 'pending' }, payouts_enabled: true })).toBe('pending');
  });

  it('is enabled for an account that may receive transfers, whether or not it may charge (ADR 152)', () => {
    const onboarded = { charges_enabled: false, payouts_enabled: true, capabilities: { transfers: 'active' } };
    expect(accountStatus(onboarded)).toBe('enabled');
    const withCards = {
      charges_enabled: true,
      payouts_enabled: true,
      capabilities: { transfers: 'active', card_payments: 'active' },
    };
    expect(accountStatus(withCards)).toBe('enabled');
    const cardsPending = { payouts_enabled: true, capabilities: { transfers: 'active', card_payments: 'pending' } };
    expect(accountStatus(cardsPending)).toBe('enabled');
  });
});

/**
 * A request to Stripe is made once (finding F09 of the production hardening audit, ADR 198 and ADR 199): only a refusal Stripe is
 * certain of is walked past to the key's next attempt; anything that leaves unknown what Stripe did is asked again under the same key.
 */
describe('A request to Stripe made once (F09)', () => {
  it('never sends a key Stripe never saw after a server error it replays: what Stripe did under the first is unknown', async () => {
    const answered = new Map<string, number>();
    const sent: string[] = [];
    const fetcher = async (_url: string, init: RequestInit) => {
      const key = (init.headers as Record<string, string>)['idempotency-key'];
      sent.push(key);
      if (key !== 'refund:1') return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200 });
      const times = (answered.get(key) ?? 0) + 1;
      answered.set(key, times);
      // Stripe answered 500 under the key, and replays that answer to every retry under it.
      return new Response(JSON.stringify({ error: { type: 'api_error', message: 'Something went wrong' } }), {
        status: 500,
        headers: times > 1 ? { 'idempotent-replayed': 'true' } : {},
      });
    };
    const api = new StripeApi('sk_test_unit', fetcher);

    await api.post('/v1/refunds', { amount: 1 }, 'refund:1');
    await api.post('/v1/refunds', { amount: 1 }, 'refund:1');

    expect(sent).toEqual(['refund:1', 'refund:1']);
  });

  it('asks for one checkout session however often the same payment is asked under its key', async () => {
    let sessions = 0;
    const stripe = fakeStripe(
      {
        'POST /v1/checkout/sessions': () => ({
          id: `cs_${++sessions}`,
          status: 'open',
          url: `https://checkout.stripe.com/c/cs_${sessions}`,
          amount_total: 1000,
          currency: 'eur',
          metadata: { reference: 'bk_1' },
        }),
      },
      { idempotency: true },
    );
    let now = Date.parse('2026-12-21T10:00:00Z');
    const provider = new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), {
      ...options,
      // The machine's time moves between the first request and its retry, as it does.
      machineClock: () => new Date((now += 1000)),
    });

    const first = await provider.createPayment({
      amount: 1000,
      currency: 'EUR',
      reference: 'bk_1',
      idempotencyKey: 'pay:1',
    });
    const again = await provider.createPayment({
      amount: 1000,
      currency: 'EUR',
      reference: 'bk_1',
      idempotencyKey: 'pay:1',
    });

    expect(again.data?.id).toBe(first.data?.id);
    expect(sessions).toBe(1);
  });

  /** A fetcher that answers every request under `key` with `status` (replayed after the first), and anything else with a refund. */
  const answering = (key: string, status: number | 'no answer') => {
    const sent: string[] = [];
    let times = 0;
    const fetcher = async (_url: string, init: RequestInit) => {
      const sentKey = (init.headers as Record<string, string>)['idempotency-key'];
      sent.push(sentKey);
      if (sentKey !== key) return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200 });
      times += 1;
      if (status === 'no answer') throw new Error('The operation was aborted due to timeout');
      return new Response(JSON.stringify({ error: { message: 'no' } }), {
        status,
        headers: times > 1 ? { 'idempotent-replayed': 'true' } : {},
      });
    };
    return { api: new StripeApi('sk_test_unit', fetcher), sent };
  };

  it.each([
    [500, 'ambiguous'],
    [503, 'ambiguous'],
    [429, 'unreachable'],
    [409, 'unreachable'],
    ['no answer', 'ambiguous'],
  ] as const)(
    'asks again under the same key after a %s, never a new one, and says it is %s',
    async (status, outcome) => {
      const { api, sent } = answering('payout:1', status);

      await api.post('/v1/transfers', { amount: 1 }, 'payout:1');
      const again = await api.post('/v1/transfers', { amount: 1 }, 'payout:1');

      expect(sent).toEqual(['payout:1', 'payout:1']);
      expect(again.isFailure() && again.error).toMatchObject({ type: 'PaymentProviderUnavailable', outcome });
    },
  );

  it('walks past a refusal Stripe is certain of, and says it was refused', async () => {
    const { api, sent } = answering('refund:2', 400);

    const first = await api.post('/v1/refunds', { amount: 1 }, 'refund:2');
    const again = await api.post('/v1/refunds', { amount: 1 }, 'refund:2');

    expect(first.isFailure() && first.error).toMatchObject({ outcome: 'refused' });
    expect(sent).toEqual(['refund:2', 'refund:2', 'refund:2:2']);
    expect(again.isSuccess()).toBe(true);
  });

  it('says an answer that cannot be read leaves unknown what Stripe did', async () => {
    const api = new StripeApi('sk_test_unit', async () => new Response('[]', { status: 200 }));

    const answered = await api.post('/v1/refunds', { amount: 1 }, 'refund:3');

    expect(answered.isFailure() && answered.error).toMatchObject({ outcome: 'ambiguous' });
  });

  it('opens a new session once the one asked under the key has expired, nobody being able to pay on it', async () => {
    let sessions = 0;
    const stripe = fakeStripe(
      {
        'POST /v1/checkout/sessions': () => ({
          id: `cs_${++sessions}`,
          status: 'open',
          url: `https://checkout.stripe.com/c/cs_${sessions}`,
          amount_total: 1000,
          currency: 'eur',
          metadata: { reference: 'bk_2' },
        }),
      },
      { idempotency: true },
    );
    let now = Date.parse('2026-12-21T10:00:00Z');
    const provider = new StripePaymentProvider(new StripeApi('sk_test_unit', stripe.fetcher), {
      ...options,
      machineClock: () => new Date(now),
    });
    const ask = () =>
      provider.createPayment({ amount: 1000, currency: 'EUR', reference: 'bk_2', idempotencyKey: 'pay:2' });

    const first = await ask();
    now += 30 * 60_000;
    expect((await ask()).data?.id).toBe(first.data?.id);
    now += 31 * 60_000;
    const after = await ask();

    expect(after.data?.id).toBe('cs_2');
    expect(stripe.sent.map(request => request.params.get('expires_at'))).toEqual([
      String(Date.parse('2026-12-21T11:00:00Z') / 1000),
      String(Date.parse('2026-12-21T11:00:00Z') / 1000),
      String(Date.parse('2026-12-21T12:01:00Z') / 1000),
      String(Date.parse('2026-12-21T12:01:00Z') / 1000),
    ]);
  });
});

describe('A request to Stripe journaled, and held past 23 hours with no certain answer (ADR 206)', () => {
  /** A journal in memory: the keys it holds answer `held`; it notes every send and answer. */
  const journalHolding = (held: string[] = []) => {
    const notes: string[] = [];
    return {
      notes,
      journal: {
        sending: async (key: string, method: string, path: string) => {
          notes.push(`sending ${key} ${method} ${path}`);
          return held.includes(key) ? ('held' as const) : ('send' as const);
        },
        answered: async (key: string, outcome: string) => void notes.push(`answered ${key} ${outcome}`),
      },
    };
  };

  it('notes each request under a key before it is sent, then what it was answered: a success, a refusal, an ambiguity', async () => {
    const fetcher = async (_url: string, init: RequestInit) => {
      const key = (init.headers as Record<string, string>)['idempotency-key'];
      if (key === 'ok') return new Response(JSON.stringify({ id: 're_1' }), { status: 200 });
      if (key === 'no') return new Response(JSON.stringify({ error: { type: 'card_error' } }), { status: 402 });
      return new Response(JSON.stringify({ error: { type: 'api_error' } }), { status: 500 });
    };
    const { journal, notes } = journalHolding();
    const api = new StripeApi('sk_test_unit', fetcher, undefined, undefined, journal);

    await api.post('/v1/refunds', { amount: 1 }, 'ok');
    await api.post('/v1/refunds', { amount: 1 }, 'no');
    await api.post('/v1/refunds', { amount: 1 }, 'maybe');
    await api.get('/v1/balance');

    expect(notes).toEqual([
      'sending ok POST /v1/refunds',
      'answered ok succeeded',
      'sending no POST /v1/refunds',
      'answered no refused',
      'sending maybe POST /v1/refunds',
      'answered maybe ambiguous',
    ]);
  });

  it('sends nothing under a held key, and answers it as ambiguous: the money it may have moved is reconciled by hand', async () => {
    const sent: string[] = [];
    const fetcher = async (url: string) => (sent.push(url), new Response(JSON.stringify({ id: 're_1' })));
    const { journal } = journalHolding(['refund:1']);
    const api = new StripeApi('sk_test_unit', fetcher, undefined, undefined, journal);

    const answer = await api.post('/v1/refunds', { amount: 1 }, 'refund:1');

    expect(sent).toEqual([]);
    expect(answer.error).toMatchObject({ type: 'PaymentProviderUnavailable' });
    expect((answer.error as { outcome?: string }).outcome).toBe('ambiguous');
  });
});
