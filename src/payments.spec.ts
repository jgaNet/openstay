import { weekday, WEEKDAYS } from './dates';
import { FakeProvider, fakeProvider } from './fake-provider';
import { day, Json, testApplication, TestApplication } from './testing';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Reads until `expected` holds, or gives the last read. */
async function until<T>(read: () => Promise<T>, expected: (value: T) => boolean, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  let value = await read();
  while (!expected(value) && Date.now() < end) {
    await pause(50);
    value = await read();
  }
  return value;
}

describe('payments', () => {
  let t: TestApplication;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = await fakeProvider();
    t = await testApplication({ ...provider.settings });
    provider.attach(t.app.address);
  });
  afterAll(async () => {
    await t.stop();
    await provider.close();
  });

  it('opens one payout account per host, changed by the provider only (request 26)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).status).toBe(404);
    expect((await t.call('POST', '/hosts/me/payout-account', traveller.token)).status).toBe(403);
    const opened = (await t.call('POST', '/hosts/me/payout-account', host.token)).body;
    expect(opened).toMatchObject({ status: 'pending', onboardingUrl: expect.stringContaining('https://fake/acct_') });
    expect((await t.call('POST', '/hosts/me/payout-account', host.token)).body).toEqual(opened);
    const providerId = String(opened.onboardingUrl).replace('https://fake/', '');

    const data = { ...provider.objects.get(providerId), status: 'enabled' };
    expect(await provider.send('account.updated', data, { secret: 'wrong' })).toBe(400);
    expect(await provider.send('account.updated', data, { age: 301 })).toBe(400);
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).body.status).toBe('pending');
    expect(await provider.account(providerId, 'enabled')).toBe(200);
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).body.status).toBe('enabled');
    // An older word arriving late changes nothing.
    expect(await provider.send('account.updated', { ...data, status: 'disabled' }, { age: 100 })).toBe(200);
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).body.status).toBe('enabled');
    expect(await provider.send('account.updated', { id: 'acct_elsewhere', status: 'enabled' })).toBe(200);
  });

  /** A booking of `nights` nights from `from` days ahead, on a new listing of a new host. */
  const booked = async (from = 10, nights = 1, fields: Record<string, unknown> = {}) => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const listingId = await t.listing(host.token, fields);
    const bookingId = String((await t.book(traveller.token, listingId, day(from), day(from + nights))).body.id);
    return { host, traveller, listingId, bookingId };
  };
  const paymentOf = async (bookingId: string, token: string) =>
    (await t.call('GET', `/bookings/${bookingId}`, token)).body.payment as Json | null;

  it('owes the total, asks for one payment, and is paid when the provider says so (requests 27 to 29)', async () => {
    const { host, traveller, bookingId } = await booked();
    expect(await paymentOf(bookingId, traveller.token)).toMatchObject({ status: 'due', amount: 12000, fee: 0 });
    expect((await t.call('POST', `/bookings/${bookingId}/pay`, host.token)).status).toBe(403);
    const first = (await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token)).body;
    const again = (await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token)).body;
    expect(again).toEqual(first);
    expect(provider.payments(bookingId)).toHaveLength(1);
    expect(await paymentOf(bookingId, host.token)).toMatchObject({ status: 'pending', amount: 12000 });
    const change = { checkIn: day(11), checkOut: day(12) };
    expect((await t.call('POST', `/bookings/${bookingId}/change-dates`, traveller.token, change)).status).toBe(409);

    const payment = provider.payments(bookingId)[0];
    const actionUrl = 'https://fake/act';
    expect(await provider.send('payment.requires_action', { ...payment, actionUrl })).toBe(200);
    expect(await paymentOf(bookingId, traveller.token)).toMatchObject({ status: 'requires_action', actionUrl });
    expect((await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token)).body).toEqual({
      ...first,
      actionUrl,
    });
    const event = `evt_${bookingId}`;
    expect(await provider.pay(String(payment.id))).toBe(200);
    const fee = provider.fee(12000);
    expect(await paymentOf(bookingId, traveller.token)).toMatchObject({ status: 'paid', amount: 12000, fee });
    // Late, twice, or out of order: a success is final.
    expect(await provider.send('payment.requires_action', { ...payment, actionUrl }, { id: event })).toBe(200);
    expect(await provider.send('payment.failed', payment, { id: event })).toBe(200);
    expect(await paymentOf(bookingId, traveller.token)).toMatchObject({ status: 'paid', fee });
    expect((await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token)).status).toBe(409);
    expect(await provider.send('payment.succeeded', { id: 'pay_elsewhere', reference: 'elsewhere', amount: 1 })).toBe(
      200,
    );
  });

  it('is due again after a failure, and paid by a new payment', async () => {
    const { traveller, bookingId } = await booked();
    await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token);
    const [failed] = provider.payments(bookingId);
    await provider.send('payment.failed', { ...failed, reason: 'card_declined' });
    expect(await paymentOf(bookingId, traveller.token)).toMatchObject({ status: 'due' });
    const retry = (await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token)).body;
    expect(retry.paymentId).not.toBe(failed.id);
    expect(provider.payments(bookingId)).toHaveLength(2);
  });
});

describe('lapses and refunds', () => {
  let t: TestApplication;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = await fakeProvider();
    t = await testApplication({ ...provider.settings, paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    provider.attach(t.app.address);
  });
  afterAll(async () => {
    await t.stop();
    await provider.close();
  });
  const read = async (bookingId: string, token: string) => (await t.call('GET', `/bookings/${bookingId}`, token)).body;
  const booked = async (fields: Record<string, unknown> = {}) => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const listingId = await t.listing(host.token, fields);
    const bookingId = String((await t.book(traveller.token, listingId, day(3), day(5))).body.id);
    return { host, traveller, listingId, bookingId };
  };
  const paid = async (bookingId: string, token: string) => {
    await t.call('POST', `/bookings/${bookingId}/pay`, token);
    const [payment] = provider.payments(bookingId);
    await provider.pay(String(payment.id));
    return payment;
  };

  it('lapses a booking unpaid past its deadline, by nobody, and refunds in full a payment too late (request 30)', async () => {
    const { traveller, bookingId } = await booked();
    await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token);
    const lapsed = await until(
      () => read(bookingId, traveller.token),
      booking => booking.status === 'lapsed',
    );
    expect(lapsed.status).toBe('lapsed');
    expect(
      (await t.list(`/bookings/${bookingId}/history`, traveller.token)).map(step => [step.status, step.by]),
    ).toEqual([
      ['confirmed', null],
      ['lapsed', null],
    ]);
    expect((await t.call('POST', `/bookings/${bookingId}/cancel`, traveller.token)).status).toBe(409);
    await provider.pay(String(provider.payments(bookingId)[0].id));
    const refunds = await until(
      async () => provider.refunds(bookingId),
      found => found.length > 0,
    );
    expect(refunds.map(each => each.amount)).toEqual([22000]);
    expect((await read(bookingId, traveller.token)).status).toBe('lapsed');
  });

  it('refunds a cancelled paid booking through the provider, again after a failure (request 31)', async () => {
    const { host, traveller, bookingId } = await booked({ cancellationPolicy: 'moderate' });
    await paid(bookingId, traveller.token);
    expect((await t.call('POST', `/bookings/${bookingId}/cancel`, traveller.token)).status).toBe(204);
    const [first] = await until(
      async () => provider.refunds(bookingId),
      found => found.length > 0,
    );
    // Moderate, three days before: half of the 22 000 of the host's lines.
    expect(first.amount).toBe(11000);
    expect(
      (
        await until(
          () => read(bookingId, host.token),
          b => (b.refund as Json).status === 'pending',
        )
      ).refund,
    ).toEqual({
      amount: 11000,
      status: 'pending',
    });
    await provider.settle(String(first.id), false);
    const retried = await until(
      async () => provider.refunds(bookingId),
      found => found.length > 1,
    );
    expect((await read(bookingId, host.token)).refund).not.toMatchObject({ status: 'refunded' });
    await provider.settle(String(retried[1].id));
    expect(await read(bookingId, traveller.token)).toMatchObject({
      status: 'cancelled',
      refund: { amount: 11000, status: 'refunded' },
      payment: { status: 'paid', refunded: 11000 },
    });
  });

  it('refunds what the host gives, never past what was paid, and lists every refund (request 32)', async () => {
    const { host, traveller, bookingId } = await booked();
    const path = `/bookings/${bookingId}/refunds`;
    expect((await t.call('POST', path, host.token, { amount: 100, reason: 'Shower' })).status).toBe(409);
    await paid(bookingId, traveller.token);
    expect((await t.call('POST', path, traveller.token, { amount: 100, reason: 'Shower' })).status).toBe(403);
    expect((await t.call('POST', path, host.token, { amount: 0, reason: 'Shower' })).status).toBe(409);
    expect((await t.call('POST', path, host.token, { amount: 100, reason: '' })).status).toBe(409);
    expect((await t.call('POST', path, host.token, { amount: '1', reason: 'Shower' })).status).toBe(400);
    const pair = await Promise.all(
      [1, 2].map(() => t.call('POST', path, host.token, { amount: 15000, reason: 'Two at once' })),
    );
    expect(pair.map(each => each.status).sort()).toEqual([201, 409]);
    expect((await t.call('POST', `/bookings/${bookingId}/cancel`, host.token)).status).toBe(204);
    // The host cancels: all 22 000 refundable, but only 7 000 is left of what was paid.
    const refunds = await t.list(path, traveller.token);
    expect(refunds.map(each => [each.amount, each.by === null])).toEqual([
      [15000, false],
      [7000, true],
    ]);
  });
});

describe('payouts', () => {
  let t: TestApplication;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = await fakeProvider();
    t = await testApplication({ ...provider.settings, jobsIntervalSeconds: 1 });
    provider.attach(t.app.address);
  });
  afterAll(async () => {
    await t.stop();
    await provider.close();
  });

  /** A host with an enabled account, and a booking of tonight on their listing, paid. */
  const paidTonight = async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const opened = (await t.call('POST', '/hosts/me/payout-account', host.token)).body;
    await provider.account(String(opened.onboardingUrl).replace('https://fake/', ''), 'enabled');
    const listingId = await t.listing(host.token);
    const bookingId = String((await t.book(traveller.token, listingId, day(0), day(1))).body.id);
    await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token);
    await provider.pay(String(provider.payments(bookingId)[0].id));
    return { host, traveller, bookingId };
  };
  const payouts = (token: string) => t.list('/hosts/me/payouts', token);

  it('pays the host what was paid less the fee, once, and again a payout that failed (requests 33 and 34)', async () => {
    const { host, bookingId } = await paidTonight();
    const due = 12000 - provider.fee(12000);
    const [first] = await until(
      async () => provider.payouts(bookingId),
      found => found.length > 0,
    );
    expect(first.amount).toBe(due);
    expect(
      await until(
        () => payouts(host.token),
        found => found.length > 0,
      ),
    ).toEqual([expect.objectContaining({ bookingIds: [bookingId], amount: due, status: 'pending' })]);
    await provider.settle(String(first.id), false);
    const [, second] = await until(
      async () => provider.payouts(bookingId),
      found => found.length > 1,
    );
    expect(second.amount).toBe(due);
    await provider.settle(String(second.id));
    await pause(1500);
    expect((await payouts(host.token)).map(each => each.status)).toEqual(['paid', 'failed']);
    expect(provider.payouts(bookingId)).toHaveLength(2);

    // Request 35: the charge, its fee, the payout that was paid; nothing failed; and the balance.
    const statement = (await t.call('GET', `/hosts/me/statement?from=${day(0)}&to=${day(1)}`, host.token)).body;
    expect((statement.lines as Json[]).map(line => [line.type, line.bookingId, line.amount])).toEqual([
      ['charge', bookingId, 12000],
      ['fee', bookingId, -provider.fee(12000)],
      ['payout', bookingId, -due],
    ]);
    expect(statement.balance).toBe(0);
    expect((await t.call('GET', `/hosts/me/statement?from=${day(-1)}&to=${day(0)}`, host.token)).body).toEqual({
      lines: [],
      balance: 0,
    });
  });
});

describe('weekly payouts, receipts and earnings', () => {
  let t: TestApplication;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = await fakeProvider();
    t = await testApplication({ ...provider.settings, jobsIntervalSeconds: 1 });
    provider.attach(t.app.address);
  });
  afterAll(async () => {
    await t.stop();
    await provider.close();
  });

  it('pays a weekly host on their weekday only, in one payout, with receipts and earnings (requests 46-48)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const path = '/hosts/me/payout-schedule';
    expect((await t.call('GET', path, host.token)).body).toEqual({ schedule: 'daily', weekday: null });
    expect((await t.call('PUT', path, host.token, { schedule: 'weekly' })).status).toBe(409);
    expect((await t.call('PUT', path, host.token, { schedule: 'monthly', weekday: 'monday' })).status).toBe(409);
    const todayName = WEEKDAYS[weekday(day(0))];
    const otherDay = WEEKDAYS[(weekday(day(0)) + 1) % 7];
    expect((await t.call('PUT', path, host.token, { schedule: 'weekly', weekday: otherDay })).status).toBe(204);
    const opened = (await t.call('POST', '/hosts/me/payout-account', host.token)).body;
    await provider.account(String(opened.onboardingUrl).replace('https://fake/', ''), 'enabled');
    const bookings: string[] = [];
    for (const n of [1, 2]) {
      const listingId = await t.listing(host.token, { title: `Room ${n}` });
      const bookingId = String((await t.book(traveller.token, listingId, day(0), day(1))).body.id);
      await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token);
      await provider.pay(String(provider.payments(bookingId)[0].id));
      bookings.push(bookingId);
    }
    await pause(1500);
    expect(await t.list('/hosts/me/payouts', host.token)).toEqual([]);
    await t.call('PUT', path, host.token, { schedule: 'weekly', weekday: todayName });
    const [payout] = await until(
      () => t.list('/hosts/me/payouts', host.token),
      found => found.length > 0,
    );
    const due = 12000 - provider.fee(12000);
    expect([[...(payout.bookingIds as string[])].sort(), payout.amount]).toEqual([[...bookings].sort(), 2 * due]);
    expect(provider.payouts(String(payout.id))).toHaveLength(1);

    const receipts = await t.list('/receipts/mine', traveller.token);
    expect(receipts.map(each => [each.number, each.kind, each.amount])).toEqual([
      [2, 'payment', 12000],
      [1, 'payment', 12000],
    ]);
    const year = Number(day(0).slice(0, 4));
    expect(await t.list(`/hosts/me/earnings?year=${year}`, host.token)).toEqual([
      { month: day(0).slice(0, 7), charged: 24000, fees: 2 * provider.fee(12000), refunded: 0, paidOut: 0 },
    ]);
    expect(await t.list(`/hosts/me/earnings?year=${year - 1}`, host.token)).toEqual([]);
  });
});

describe('reconciliation, tourist tax and disputes', () => {
  let t: TestApplication;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = await fakeProvider();
    t = await testApplication({ ...provider.settings, jobsIntervalSeconds: 1, adminEmails: ['account1@test.example'] });
    provider.attach(t.app.address);
  });
  afterAll(async () => {
    await t.stop();
    await provider.close();
  });

  it('compares the day with the provider for an administrator only, and sums the tax collected (requests 37, 38)', async () => {
    const admin = await t.account();
    const host = await t.account(['host']);
    const traveller = await t.account();
    const listingId = await t.listing(host.token, { city: 'Annecy' });
    await t.call('PUT', `/listings/${listingId}/tourist-tax`, host.token, { perGuestPerNight: 150 });
    const bookingId = String((await t.book(traveller.token, listingId, day(10), day(12), 2)).body.id);
    await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token);
    await provider.pay(String(provider.payments(bookingId)[0].id));
    const path = `/admin/reconciliation?date=${day(0)}`;
    expect((await t.call('GET', path, host.token)).status).toBe(403);
    expect((await t.call('GET', path, admin.token)).body).toEqual({ date: day(0), matched: 2, mismatches: [] });
    provider.transactions.push({ type: 'payout', amount: -5, reference: 'nowhere', at: new Date().toISOString() });
    expect((await t.call('GET', path, admin.token)).body.mismatches).toEqual([
      { type: 'payout', reference: 'nowhere', provider: -5, openstay: null },
    ]);

    // Two guests, two nights, at 150 each.
    const month = day(10).slice(0, 7);
    expect(await t.list(`/hosts/me/tourist-tax?month=${month}`, host.token)).toEqual([
      { city: 'Annecy', collected: 600 },
    ]);
    expect((await t.call('GET', '/hosts/me/tourist-tax?month=2026-13', host.token)).status).toBe(400);
  });

  it('holds the payout while a dispute is open, and pays nothing once it is lost (request 39)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const opened = (await t.call('POST', '/hosts/me/payout-account', host.token)).body;
    const listingId = await t.listing(host.token);
    const bookingId = String((await t.book(traveller.token, listingId, day(0), day(1))).body.id);
    await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token);
    const payment = provider.payments(bookingId)[0];
    await provider.pay(String(payment.id));
    const dispute = { id: `dp_${bookingId}`, payment: payment.id, amount: 12000 };
    await provider.send('dispute.created', dispute);
    const read = async () => (await t.call('GET', `/bookings/${bookingId}`, host.token)).body.payment as Json;
    expect(await read()).toMatchObject({ disputed: true });
    await provider.account(String(opened.onboardingUrl).replace('https://fake/', ''), 'enabled');
    await pause(1500);
    expect(provider.payouts(bookingId)).toEqual([]);
    await provider.send('dispute.closed', { ...dispute, outcome: 'lost' });
    expect(await read()).toMatchObject({ disputed: false, dispute: { outcome: 'lost' } });
    await provider.send('dispute.created', dispute);
    expect(await read()).toMatchObject({ disputed: false });
    await pause(1500);
    expect(provider.payouts(bookingId)).toEqual([]);
    const statement = (await t.call('GET', `/hosts/me/statement?from=${day(0)}&to=${day(1)}`, host.token)).body;
    expect(statement.lines).toContainEqual(expect.objectContaining({ type: 'dispute', bookingId, amount: -12000 }));
  });
});

describe('a payment declared by the host', () => {
  let t: TestApplication;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = await fakeProvider();
    t = await testApplication({ ...provider.settings, paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    provider.attach(t.app.address);
  });
  afterAll(async () => {
    await t.stop();
    await provider.close();
  });

  it('reads declared, never verified, never lapses and is not paid through the provider (request 36)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    const listingId = await t.listing(host.token);
    const bookingId = String((await t.book(traveller.token, listingId, day(3), day(4))).body.id);
    const path = `/bookings/${bookingId}/declare-paid`;
    expect((await t.call('POST', path, traveller.token)).status).toBe(403);
    expect((await t.call('POST', path, host.token)).status).toBe(204);
    expect((await t.call('POST', path, host.token)).status).toBe(409);
    expect((await t.call('POST', `/bookings/${bookingId}/pay`, traveller.token)).status).toBe(409);
    await pause(2500);
    expect((await t.call('GET', `/bookings/${bookingId}`, host.token)).body).toMatchObject({
      status: 'confirmed',
      payment: { status: 'declared', verified: false },
    });
    expect(provider.payments(bookingId)).toEqual([]);
  });
});

describe('without a provider', () => {
  it('starts, and refuses only what needs the provider (request 26)', async () => {
    const t = await testApplication();
    try {
      const host = await t.account(['host']);
      const traveller = await t.account();
      const listingId = await t.listing(host.token);
      const booking = await t.book(traveller.token, listingId, day(10), day(11));
      expect(booking.status).toBe(201);
      expect((await t.call('POST', '/hosts/me/payout-account', host.token)).status).toBe(409);
      expect((await t.call('POST', `/bookings/${booking.body.id}/pay`, traveller.token)).status).toBe(409);
    } finally {
      await t.stop();
    }
  });
});

export { pause, until };
