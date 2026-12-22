import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host gives promotion codes on a listing (ADR 47): a traveller quotes with one, the quote keeps it when its discount is the one
 * that applies, and a booking made from that quote takes one use. The last use cannot be taken twice.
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

/** A published listing in Lisbon at 100 euros a night, and returns its id. */
async function listing(token: string): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 10000,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

/** The day `days` from today, written YYYY-MM-DD, in UTC: the days the last-minute discount counts from. */
const dayFromToday = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const codesOf = async (listingId: string, token: string) =>
  (await (await request('GET', `/listings/${listingId}/codes`, undefined, token)).json()) as {
    id: string;
    code: string;
    percent: number;
    uses: number;
    usesLeft: number;
  }[];

const quoteOf = async (quoteId: string, token: string) =>
  (await (await request('GET', `/quotes/${quoteId}`, undefined, token)).json()) as {
    code: string | null;
    lines: { label: string; for: string; amount: number }[];
  };

describe('A promotion code of a listing', () => {
  it('is created by its host, kept in capitals, and listed in the order it was created with its uses left', async () => {
    const host = await account('host-codes-1@example.com', ['host']);
    const id = await listing(host);

    expect(
      (await command('POST', `/listings/${id}/codes`, { code: 'friends26', percent: 10, uses: 3 }, host)).status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/listings/${id}/codes`, { code: 'Returning', percent: 20, uses: 1 }, host)).status,
    ).toBe('SUCCESS');

    expect(await codesOf(id, host)).toEqual([
      { id: expect.any(String), code: 'FRIENDS26', percent: 10, uses: 3, usesLeft: 3 },
      { id: expect.any(String), code: 'RETURNING', percent: 20, uses: 1, usesLeft: 1 },
    ]);
  });

  it('is refused for a name the listing already has, a new name that is not 8 to 20 letters and digits, and a value out of range', async () => {
    const host = await account('host-codes-2@example.com', ['host']);
    const id = await listing(host);
    await command('POST', `/listings/${id}/codes`, { code: 'FRIENDSOF', percent: 10, uses: 1 }, host);

    expect(
      (await command('POST', `/listings/${id}/codes`, { code: 'friendsof', percent: 10, uses: 1 }, host)).status,
    ).toBe('ERROR');
    expect((await command('POST', `/listings/${id}/codes`, { code: 'ABC', percent: 10, uses: 1 }, host)).status).toBe(
      'ERROR',
    );
    // Seven letters was a name once; a new code is 8 at least, so it is not guessed by trying names.
    const short = await command('POST', `/listings/${id}/codes`, { code: 'ABCDEFG', percent: 10, uses: 1 }, host);
    expect(short).toMatchObject({ status: 'ERROR', error: 'InvalidPromotionCode' });
    expect(
      (await command('POST', `/listings/${id}/codes`, { code: 'ABCDE-F', percent: 10, uses: 1 }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${id}/codes`, { code: 'NEWCODE1', percent: 51, uses: 1 }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${id}/codes`, { code: 'NEWCODE1', percent: 10, uses: 0 }, host)).status,
    ).toBe('ERROR');
  });

  it("is created and read by the listing's host only; anyone else creates nothing and reads a listing that is not there", async () => {
    const host = await account('host-codes-3@example.com', ['host']);
    const someoneElse = await account('someone-codes-3@example.com', ['host']);
    const id = await listing(host);

    expect(
      (await command('POST', `/listings/${id}/codes`, { code: 'NOTMINE1', percent: 10, uses: 1 }, someoneElse)).status,
    ).toBe('ERROR');
    expect((await request('GET', `/listings/${id}/codes`, undefined, someoneElse)).status).toBe(404);
    expect((await request('GET', `/listings/${id}/codes`)).status).toBe(401);
  });

  it('is given to a quote as its discount, named, when that is the largest one; the quote keeps the code in capitals', async () => {
    const host = await account('host-codes-4@example.com', ['host']);
    const traveller = await account('traveller-codes-4@example.com', ['traveller']);
    const id = await listing(host);
    await command('POST', `/listings/${id}/codes`, { code: 'friends26', percent: 15, uses: 5 }, host);

    const given = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 2, code: 'friends26' },
      traveller,
    );
    const quote = await quoteOf(given.result!.id, traveller);
    expect(quote.code).toBe('FRIENDS26');
    expect(quote.lines.filter(line => line.label.includes('discount') || line.label === 'Promotion code')).toEqual([
      { label: 'Promotion code', for: 'host', amount: -4500 },
    ]);
  });

  it('is not applied when another discount is larger, and the quote then has no code', async () => {
    const host = await account('host-codes-5@example.com', ['host']);
    const traveller = await account('traveller-codes-5@example.com', ['traveller']);
    const id = await listing(host);
    await command('PUT', `/listings/${id}/discounts`, { weeklyPercent: 20, monthlyPercent: 0 }, host);
    await command('POST', `/listings/${id}/codes`, { code: 'SMALLER1', percent: 10, uses: 5 }, host);

    const given = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(17), guests: 2, code: 'SMALLER1' },
      traveller,
    );
    const quote = await quoteOf(given.result!.id, traveller);
    expect(quote.code).toBeNull();
    expect(quote.lines.map(line => line.label)).not.toContain('Promotion code');
  });

  it('refuses a quote with a code the listing does not have, or one with no use left', async () => {
    const host = await account('host-codes-6@example.com', ['host']);
    const traveller = await account('traveller-codes-6@example.com', ['traveller']);
    const id = await listing(host);
    await command('POST', `/listings/${id}/codes`, { code: 'ONCEONLY', percent: 10, uses: 1 }, host);

    const unknown = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 2, code: 'NOPE' },
      traveller,
    );
    expect(unknown.status).toBe('ERROR');

    const first = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 2, code: 'ONCEONLY' },
      traveller,
    );
    expect(first.status).toBe('SUCCESS');
    await command('POST', '/bookings', { quoteId: first.result!.id }, traveller);

    const spent = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(20), checkOut: dayFromToday(22), guests: 2, code: 'ONCEONLY' },
      traveller,
    );
    expect(spent.status).toBe('ERROR');
  });

  it('is used once by a booking made from a quote with it; of two bookings with the last use only one is made', async () => {
    const host = await account('host-codes-7@example.com', ['host']);
    const traveller = await account('traveller-codes-7@example.com', ['traveller']);
    const id = await listing(host);
    await command('POST', `/listings/${id}/codes`, { code: 'LASTONE1', percent: 10, uses: 2 }, host);

    const quoteA = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(30), checkOut: dayFromToday(32), guests: 2, code: 'LASTONE1' },
      traveller,
    );
    const quoteB = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(40), checkOut: dayFromToday(42), guests: 2, code: 'LASTONE1' },
      traveller,
    );

    expect((await command('POST', '/bookings', { quoteId: quoteA.result!.id }, traveller)).status).toBe('SUCCESS');
    expect((await codesOf(id, host))[0].usesLeft).toBe(1);

    expect((await command('POST', '/bookings', { quoteId: quoteB.result!.id }, traveller)).status).toBe('SUCCESS');
    expect((await codesOf(id, host))[0].usesLeft).toBe(0);
  });

  it('gives its use back when the booking made from the quote is then refused, so a refused booking uses nothing', async () => {
    const host = await account('host-codes-8@example.com', ['host']);
    const traveller = await account('traveller-codes-8@example.com', ['traveller']);
    const id = await listing(host);
    await command('POST', `/listings/${id}/codes`, { code: 'TWICETWO', percent: 10, uses: 3 }, host);

    // Two quotes of the same nights, made before either is booked.
    const ask = () =>
      command(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(50), checkOut: dayFromToday(52), guests: 2, code: 'TWICETWO' },
        traveller,
      );
    const quote = await ask();
    const again = await ask();
    expect((await command('POST', '/bookings', { quoteId: quote.result!.id }, traveller)).status).toBe('SUCCESS');
    expect((await codesOf(id, host))[0].usesLeft).toBe(2);

    // The same nights are taken by the first booking: the other quote's booking is refused, and its use comes back.
    expect((await command('POST', '/bookings', { quoteId: again.result!.id }, traveller)).status).toBe('ERROR');
    expect((await codesOf(id, host))[0].usesLeft).toBe(2);

    // The first quote asked again answers its booking, and takes nothing: a quote is booked once.
    expect((await command('POST', '/bookings', { quoteId: quote.result!.id }, traveller)).status).toBe('SUCCESS');
    expect((await codesOf(id, host))[0].usesLeft).toBe(2);
  });

  it('is used once by two bookings sent at once with one idempotency key: the second answers the first and gives its use back', async () => {
    const host = await account('host-codes-9@example.com', ['host']);
    const traveller = await account('traveller-codes-9@example.com', ['traveller']);
    const id = await listing(host);
    await command('POST', `/listings/${id}/codes`, { code: 'RETRIED1', percent: 10, uses: 3 }, host);
    const quote = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(60), checkOut: dayFromToday(62), guests: 2, code: 'RETRIED1' },
      traveller,
    );

    // The key goes in the Idempotency-Key header, as a client that retries sends it.
    const book = async () => {
      const accepted = await fetch(`${api}/bookings`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${traveller}`,
          'idempotency-key': 'retry-of-one-booking',
        },
        body: JSON.stringify({ quoteId: quote.result!.id }),
      });
      expect(accepted.status).toBe(202);
      return settled(((await accepted.json()) as { operationId: string }).operationId, traveller);
    };
    const [first, second] = await Promise.all([book(), book()]);
    expect([first, second].map(each => [each.status, (each as { error?: unknown }).error ?? null])).toEqual([
      ['SUCCESS', null],
      ['SUCCESS', null],
    ]);
    expect(second.result!.id).toBe(first.result!.id);
    expect((await codesOf(id, host))[0].usesLeft).toBe(2);
  });

  it('is not guessed: past 10 wrong codes at a listing today, a traveller is not tried with another, the right one included (ADR 156)', async () => {
    const host = await account('host-codes-10@example.com', ['host']);
    const traveller = await account('traveller-codes-10@example.com', ['traveller']);
    const another = await account('another-codes-10@example.com', ['traveller']);
    const id = await listing(host);
    await command('POST', `/listings/${id}/codes`, { code: 'GUESSME2027', percent: 10, uses: 5 }, host);
    const stay = (code?: string) => ({
      listingId: id,
      checkIn: dayFromToday(70),
      checkOut: dayFromToday(72),
      guests: 2,
      ...(code ? { code } : {}),
    });

    for (let i = 0; i < 10; i++) {
      expect(await command('POST', '/quotes', stay(`WRONGCODE${i}`), traveller)).toMatchObject({
        status: 'ERROR',
        error: 'PromotionCodeNotAvailable',
      });
    }
    // The right code is not tried now: the answer says nothing about it.
    expect(await command('POST', '/quotes', stay('GUESSME2027'), traveller)).toMatchObject({
      status: 'ERROR',
      error: 'TooManyPromotionCodeTries',
    });
    const price = await request(
      'GET',
      `/listings/${id}/price?checkIn=${dayFromToday(70)}&checkOut=${dayFromToday(72)}&guests=2&code=GUESSME2027`,
      undefined,
      traveller,
    );
    expect(price.status).toBe(400);
    expect(await price.json()).toMatchObject({ error: 'TooManyPromotionCodeTries' });
    // The stay is still quoted without a code, and another traveller still quotes with the code.
    expect((await command('POST', '/quotes', stay(), traveller)).status).toBe('SUCCESS');
    expect((await command('POST', '/quotes', stay('GUESSME2027'), another)).status).toBe('SUCCESS');
  });
});
