import { freePort, killServer, startServer, temporaryDatabase } from '../testing';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

describe('bookings across several servers on the same database', () => {
  it('confirms exactly one booking of the same nights, and one per idempotency key', async () => {
    const database = temporaryDatabase();
    const ports = await Promise.all([freePort(), freePort(), freePort()]);
    const starting = ports.map(port => startServer(database.path, port));
    try {
      await Promise.all(starting);
      const call = async (port: number, method: string, path: string, body?: unknown, token?: string, key?: string) => {
        const headers: Record<string, string> = {};
        if (body !== undefined) headers['content-type'] = 'application/json';
        if (token) headers.authorization = `Bearer ${token}`;
        if (key) headers['idempotency-key'] = key;
        const response = await fetch(`http://127.0.0.1:${port}/v1${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : undefined };
      };
      const [first] = ports;
      async function account(email: string, roles: string[]): Promise<string> {
        await call(first, 'POST', '/accounts', { email, password: 'secret-pass', roles });
        return (await call(first, 'POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
      }

      const host = await account('host@example.com', ['host']);
      const listing = { title: 'Loft', city: 'Lyon', capacity: 2, nightlyPrice: 9000, cleaningFee: 0 };
      const { id } = (await call(first, 'POST', '/listings', { ...listing, cancellationPolicy: 'strict' }, host)).body;
      await call(first, 'POST', `/listings/${id}/publish`, undefined, host);
      const travellers: string[] = [];
      for (let i = 0; i < 12; i++) travellers.push(await account(`t${i}@example.com`, ['traveller']));

      for (const from of [10, 20, 30]) {
        const quotes = await Promise.all(
          travellers.map(async (token, i) => {
            const body = { listingId: id, checkIn: inDays(from + (i % 3)), checkOut: inDays(from + 3), guests: 1 };
            return (await call(first, 'POST', '/quotes', body, token)).body.id as string;
          }),
        );
        const answers = await Promise.all(
          quotes.map((quoteId, i) => call(ports[i % ports.length], 'POST', '/bookings', { quoteId }, travellers[i])),
        );
        expect(answers.filter(answer => answer.status === 201)).toHaveLength(1);
        expect(answers.filter(answer => answer.status === 409)).toHaveLength(travellers.length - 1);
      }
      expect((await call(first, 'GET', `/listings/${id}/bookings`, undefined, host)).body).toHaveLength(3);

      const quote = await call(
        first,
        'POST',
        '/quotes',
        { listingId: id, checkIn: inDays(50), checkOut: inDays(52), guests: 1 },
        travellers[0],
      );
      const retries = await Promise.all(
        Array.from({ length: 9 }, (_, i) =>
          call(ports[i % ports.length], 'POST', '/bookings', { quoteId: quote.body.id }, travellers[0], 'retry'),
        ),
      );
      expect(new Set(retries.map(answer => answer.body.id)).size).toBe(1);
      expect(retries.filter(answer => answer.status === 201)).toHaveLength(1);
      expect((await call(first, 'GET', `/listings/${id}/bookings`, undefined, host)).body).toHaveLength(4);
    } finally {
      await Promise.all(starting.map(started => started.then(killServer, () => undefined)));
      database.remove();
    }
  }, 60_000);
});
