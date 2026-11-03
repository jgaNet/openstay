import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A quote over HTTP: the host declares the city's tax; a traveller asks for a quote and reads it, named line by line;
 * the quote does not change when the host changes the terms afterwards; and each refusal is the operation's error.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const listingBody = {
  title: 'A place',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
};

/** Drafts a listing and, unless told otherwise, publishes it. Returns its id. */
async function listing(token: string, publish = true): Promise<string> {
  const drafted = await command('POST', '/listings', listingBody, token);
  const id = drafted.result!.id;
  if (publish) await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const ask = (token: string, listingId: string, checkIn = '2027-03-02', checkOut = '2027-03-05', guests = 2) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

const read = async (id: string, token: string) => {
  const response = await request('GET', `/quotes/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

describe('A quote', () => {
  it('names every euro, and keeps the quote as it was given when the host changes the terms afterwards', async () => {
    const host = await account('host-quote-1@example.com', ['host']);
    const traveller = await account('traveller-quote-1@example.com', ['traveller']);
    const id = await listing(host);

    expect((await command('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 500 }, host)).status).toBe(
      'SUCCESS',
    );
    expect(((await (await request('GET', `/listings/${id}`)).json()) as { touristTax: number }).touristTax).toBe(500);

    const given = await ask(traveller, id);
    expect(given.status).toBe('SUCCESS');
    const quoteId = given.result!.id;

    const { status, body } = await read(quoteId, traveller);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: quoteId,
      listingId: id,
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      guests: 2,
      nights: 3,
      total: 35000,
      cancellationPolicy: 'flexible',
      lines: [
        { label: 'Nights', for: 'host', amount: 30000 },
        { label: 'Cleaning fee', for: 'host', amount: 2000 },
        { label: 'Tourist tax', for: 'external', amount: 3000 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ],
    });
    expect(body).not.toHaveProperty('travellerId');
    const untilMs = Date.parse(body.validUntil as string) - Date.now();
    expect(untilMs).toBeGreaterThan(1_700_000);
    expect(untilMs).toBeLessThanOrEqual(1_800_000);

    // The host changes the price, the fee and the tax; the quote already given stays as it was.
    expect((await command('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 900 }, host)).status).toBe(
      'SUCCESS',
    );
    expect(
      (await command('PUT', `/listings/${id}`, { ...listingBody, nightlyPrice: 20000, cleaningFee: 0 }, host)).status,
    ).toBe('SUCCESS');
    expect((await read(quoteId, traveller)).body).toEqual(body);
  });

  it('names the price of each night in date order, as a season priced it, and the nights add up to the nights line', async () => {
    const host = await account('host-quote-nights@example.com', ['host']);
    const traveller = await account('traveller-quote-nights@example.com', ['traveller']);
    const id = await listing(host);
    // A season over 2027-03-03 and 2027-03-04: the day after the last night (2027-03-05) is not included.
    expect(
      (
        await command(
          'POST',
          `/listings/${id}/seasonal-prices`,
          { from: '2027-03-03', to: '2027-03-05', nightlyPrice: 20000 },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    const { status, body } = await read((await ask(traveller, id)).result!.id, traveller);
    expect(status).toBe(200);
    expect(body.nightlyPrices).toEqual([
      { date: '2027-03-02', price: 10000 },
      { date: '2027-03-03', price: 20000 },
      { date: '2027-03-04', price: 20000 },
    ]);
    const nightsLine = (body.lines as { label: string; amount: number }[]).find(line => line.label === 'Nights');
    expect(nightsLine?.amount).toBe(50000);
    expect((body.nightlyPrices as { price: number }[]).reduce((sum, night) => sum + night.price, 0)).toBe(
      nightsLine?.amount,
    );
  });

  it('is read only by the traveller who asked for it', async () => {
    const host = await account('host-quote-2@example.com', ['host']);
    const traveller = await account('traveller-quote-2@example.com', ['traveller']);
    const someoneElse = await account('someone-quote-2@example.com', ['traveller']);
    const id = await listing(host);
    const quoteId = (await ask(traveller, id)).result!.id;

    expect((await read(quoteId, someoneElse)).status).toBe(404);
    expect((await read('no-such-quote', traveller)).status).toBe(404);
    expect((await request('GET', `/quotes/${quoteId}`)).status).toBe(401);
  });

  it('is refused as the operation error when the listing, the caller, the guests, the dates or the nights do not take it', async () => {
    const host = await account('host-quote-3@example.com', ['host']);
    const traveller = await account('traveller-quote-3@example.com', ['traveller']);
    const id = await listing(host);
    const draft = await listing(host, false);

    expect((await ask(host, id)).status).toBe('ERROR');
    expect((await ask(traveller, draft)).status).toBe('ERROR');
    expect((await ask(traveller, id, '2027-03-02', '2027-03-05', 3)).status).toBe('ERROR');
    expect((await ask(traveller, id, '2020-01-02', '2020-01-05')).status).toBe('ERROR');
    expect((await ask(traveller, id, '2027-03-02', '2027-03-02')).status).toBe('ERROR');

    await command('POST', `/listings/${id}/block`, { from: '2027-03-03', to: '2027-03-04' }, host);
    expect((await ask(traveller, id)).status).toBe('ERROR');
    expect((await ask(traveller, id, '2027-03-06', '2027-03-08')).status).toBe('SUCCESS');
  });

  it('is refused to a caller who is only a host, and to nobody signed in', async () => {
    const host = await account('host-quote-4@example.com', ['host']);
    const id = await listing(host);

    expect((await ask(host, id)).status).toBe('ERROR');
    const anonymous = await request('POST', '/quotes', {
      listingId: id,
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      guests: 2,
    });
    expect(anonymous.status).toBe(401);
  });
});

describe('The house rules of a quote and of a booking', () => {
  it('are the listing’s as the quote showed them, and a booking keeps the ones its quote showed', async () => {
    const host = await account('host-rules-quote@example.com', ['host']);
    const traveller = await account('traveller-rules-quote@example.com', ['traveller']);
    const id = await listing(host);

    const rules = { pets: true, smoking: false, events: false, checkInFrom: '14:00', checkOutBefore: '10:30' };
    expect((await command('PUT', `/listings/${id}/house-rules`, rules, host)).status).toBe('SUCCESS');

    const quoteId = (await ask(traveller, id)).result!.id;
    expect((await read(quoteId, traveller)).body).toMatchObject({ houseRules: rules });

    // The host changes the rules afterwards: the quote, and the booking made from it, keep them as accepted.
    const changed = { ...rules, pets: false, checkInFrom: '16:00' };
    expect((await command('PUT', `/listings/${id}/house-rules`, changed, host)).status).toBe('SUCCESS');
    expect(((await (await request('GET', `/listings/${id}`)).json()) as { houseRules: unknown }).houseRules).toEqual(
      changed,
    );
    expect((await read(quoteId, traveller)).body).toMatchObject({ houseRules: rules });

    const booked = await command('POST', '/bookings', { quoteId }, traveller);
    expect(booked.status).toBe('SUCCESS');
    const booking = (await (await request('GET', `/bookings/${booked.result!.id}`, undefined, traveller)).json()) as {
      houseRules: unknown;
    };
    expect(booking.houseRules).toEqual(rules);

    // A quote given after the change shows the changed rules.
    const fresh = (await ask(traveller, id, '2027-04-02', '2027-04-05')).result!.id;
    expect((await read(fresh, traveller)).body).toMatchObject({ houseRules: changed });
  });
});

/** The amount of the nights line of a quote as read over HTTP. */
const nightsLine = (body: Record<string, unknown>) =>
  (body.lines as { label: string; amount: number }[]).find(line => line.label === 'Nights')?.amount;

describe('A quote under seasonal prices', () => {
  it('prices each night at its own price, and a quote given before a season keeps the price it showed', async () => {
    const host = await account('host-quote-season@example.com', ['host']);
    const traveller = await account('traveller-quote-season@example.com', ['traveller']);
    const id = await listing(host);

    const before = (await ask(traveller, id)).result!.id;
    expect(nightsLine((await read(before, traveller)).body)).toBe(30000);

    expect(
      (
        await command(
          'POST',
          `/listings/${id}/seasonal-prices`,
          { from: '2027-03-03', to: '2027-03-05', nightlyPrice: 20000 },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    // 2 March at 10000, then 3 and 4 March at 20000: the nights line is the sum of the three.
    const after = (await ask(traveller, id)).result!.id;
    expect(nightsLine((await read(after, traveller)).body)).toBe(50000);
    expect((await read(after, traveller)).body).toMatchObject({
      total: 52000,
      lines: [
        { label: 'Nights', for: 'host', amount: 50000 },
        { label: 'Cleaning fee', for: 'host', amount: 2000 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ],
    });
    expect(nightsLine((await read(before, traveller)).body)).toBe(30000);
  });
});

describe('A quote under the discounts of a host', () => {
  it('takes the weekly discount from 7 nights and the monthly one from 28 instead, on the nights only; a quote given before keeps what it showed', async () => {
    const host = await account('host-quote-discounts@example.com', ['host']);
    const traveller = await account('traveller-quote-discounts@example.com', ['traveller']);
    const id = await listing(host);

    const before = (await ask(traveller, id, '2027-03-02', '2027-03-09')).result!.id;
    expect((await read(before, traveller)).body).toMatchObject({ total: 72000 });

    expect(
      (await command('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 25 }, host)).status,
    ).toBe('SUCCESS');

    // 7 nights at 10000: 10 % of 70000 is a line of −7000 for the host, after the nights; the fee is not discounted.
    const weekly = (await ask(traveller, id, '2027-03-02', '2027-03-09')).result!.id;
    expect((await read(weekly, traveller)).body).toMatchObject({
      total: 65000,
      lines: [
        { label: 'Nights', for: 'host', amount: 70000 },
        { label: 'Weekly discount', for: 'host', amount: -7000 },
        { label: 'Cleaning fee', for: 'host', amount: 2000 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ],
    });

    // 28 nights: the monthly discount, 25 % of 280000, instead of the weekly one.
    const monthly = (await ask(traveller, id, '2027-03-02', '2027-03-30')).result!.id;
    expect((await read(monthly, traveller)).body).toMatchObject({
      lines: [
        { label: 'Nights', for: 'host', amount: 280000 },
        { label: 'Monthly discount', for: 'host', amount: -70000 },
        { label: 'Cleaning fee', for: 'host', amount: 2000 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ],
    });

    // The quote given before the discounts keeps no discount line.
    expect((await read(before, traveller)).body).toMatchObject({ total: 72000 });
    expect(((await read(before, traveller)).body.lines as { label: string }[]).map(line => line.label)).toEqual([
      'Nights',
      'Cleaning fee',
      'Tourist tax',
      'Platform share',
    ]);
  });
});

/** The day `days` after today, in UTC, written YYYY-MM-DD: the dates a window is tested at, whatever the day it runs. */
const dayAhead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('A quote under the booking window of a host', () => {
  it('refuses a stay that starts with less notice, or further ahead, than the listing takes; a quote given before keeps what it showed', async () => {
    const host = await account('host-quote-window@example.com', ['host']);
    const traveller = await account('traveller-quote-window@example.com', ['traveller']);
    const id = await listing(host);

    const before = await ask(traveller, id, dayAhead(2), dayAhead(4));
    expect(before.status).toBe('SUCCESS');

    expect(
      (await command('PUT', `/listings/${id}/booking-window`, { minNoticeDays: 3, maxAdvanceDays: 10 }, host)).status,
    ).toBe('SUCCESS');

    expect((await ask(traveller, id, dayAhead(2), dayAhead(4))).status).toBe('ERROR'); // 2 days of notice, 3 needed
    expect((await ask(traveller, id, dayAhead(11), dayAhead(13))).status).toBe('ERROR'); // 11 days ahead, 10 allowed
    expect((await ask(traveller, id, dayAhead(3), dayAhead(5))).status).toBe('SUCCESS'); // the notice needed exactly
    expect((await ask(traveller, id, dayAhead(10), dayAhead(12))).status).toBe('SUCCESS'); // the days ahead allowed exactly

    expect((await read(before.result!.id, traveller)).status).toBe(200);
  });
});

/** The first day from `days` ahead that falls on the weekday (0 is sunday, 6 saturday) in UTC, written YYYY-MM-DD. */
const onWeekday = (weekday: number, days: number) => {
  let day = new Date(Date.now() + days * 86_400_000);
  while (day.getUTCDay() !== weekday) day = new Date(day.getTime() + 86_400_000);
  return day.toISOString().slice(0, 10);
};
const plusDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

describe('A quote under the arrival days of a host', () => {
  it('refuses a check-in or a check-out on a day the host does not take, and gives a stay that starts and ends on the days it takes', async () => {
    const host = await account('host-quote-arrival@example.com', ['host']);
    const traveller = await account('traveller-quote-arrival@example.com', ['traveller']);
    const id = await listing(host);

    expect(
      (
        await command(
          'PUT',
          `/listings/${id}/arrival-days`,
          { checkInDays: ['saturday'], checkOutDays: ['saturday'] },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    const saturday = onWeekday(6, 10);
    const sunday = onWeekday(0, 10);
    expect((await ask(traveller, id, saturday, plusDays(saturday, 7))).status).toBe('SUCCESS');
    expect((await ask(traveller, id, sunday, plusDays(sunday, 6))).status).toBe('ERROR'); // a check-in on a sunday
    expect((await ask(traveller, id, saturday, plusDays(saturday, 8))).status).toBe('ERROR'); // a check-out on a sunday
  });
});
