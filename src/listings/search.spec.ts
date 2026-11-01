import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('searching listings', () => {
  let directory: string;
  let databasePath: string;
  let app: Application;
  let host: Signed;
  let traveller: Signed;

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    const created = await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    return { id: created.body.id, token: login.body.token };
  }

  /** A listing created by the host with `overrides`, and moved to `status` through the lifecycle. */
  async function listing(
    overrides: Partial<typeof description>,
    status: 'draft' | 'published' | 'suspended' | 'archived' = 'published',
  ): Promise<string> {
    const id = (await send('POST', '/listings', { ...description, ...overrides }, host.token)).body.id;
    if (status !== 'draft') await act(id, 'publish');
    if (status === 'suspended') await act(id, 'suspend');
    if (status === 'archived') await act(id, 'archive');
    return id;
  }
  const act = (id: string, action: 'publish' | 'suspend' | 'archive') =>
    send('POST', `/listings/${id}/${action}`, undefined, host.token);

  /** The ids a search for `query` finds, in the order it gives them. */
  async function found(query: string): Promise<string[]> {
    const reply = await send('GET', `/listings${query}`);
    expect(reply.status).toBe(200);
    return reply.body.map((listing: { id: string }) => listing.id);
  }

  /** Sets a listing's publication time directly, so that two listings can share one. */
  function setPublishedAt(id: string, publishedAt: string): void {
    const other = new DatabaseSync(databasePath);
    other.prepare('UPDATE listings SET published_at = ? WHERE id = ?').run(publishedAt, id);
    other.close();
  }

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-search-'));
    databasePath = join(directory, 'openstay.db');
    app = await createApplication({ databasePath });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  describe('what it finds', () => {
    it('finds a published listing in the city with the listing as the host sees it, for anyone', async () => {
      const id = await listing({});
      const reply = await send('GET', '/listings?city=Lisbon');
      expect(reply.status).toBe(200);
      expect(reply.body).toEqual([
        {
          id,
          hostId: host.id,
          ...description,
          status: 'published',
          minNights: 1,
          maxNights: 365,
          touristTax: 0,
          bookingMode: 'instant',
          amenities: [],
          houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        },
      ]);
      expect((await send('GET', '/listings?city=Lisbon', undefined, traveller.token)).body).toEqual(reply.body);
    });

    it('matches the city whatever its case, letters outside ASCII included', async () => {
      const id = await listing({ city: 'Évora' });
      expect(await found('?city=évora')).toEqual([id]);
      expect(await found('?city=ÉVORA')).toEqual([id]);
      expect(await found('?city=éVoRa')).toEqual([id]);
    });

    it('trims the city of the search and refuses one that is blank', async () => {
      const id = await listing({});
      expect(await found('?city=%20%20Lisbon%20')).toEqual([id]);
      expect((await send('GET', '/listings?city=%20%20')).status).toBe(400);
    });

    it('does not find listings in another city', async () => {
      await listing({ city: 'Porto' });
      expect(await found('?city=Lisbon')).toEqual([]);
    });

    it('never finds a draft, a suspended or an archived listing', async () => {
      await listing({ title: 'draft' }, 'draft');
      await listing({ title: 'suspended' }, 'suspended');
      await listing({ title: 'archived' }, 'archived');
      expect(await found('?city=Lisbon')).toEqual([]);
    });

    it('finds only a listing with room for the guests asked, and any listing when none are asked', async () => {
      const small = await listing({ capacity: 1 });
      const two = await listing({ capacity: 2 });
      const four = await listing({ capacity: 4 });
      expect((await found('?city=Lisbon')).sort()).toEqual([small, two, four].sort());
      expect((await found('?city=Lisbon&guests=1')).sort()).toEqual([small, two, four].sort());
      expect((await found('?city=Lisbon&guests=2')).sort()).toEqual([two, four].sort());
      expect(await found('?city=Lisbon&guests=5')).toEqual([]);
    });

    it('refuses a number of guests below 1, or one that is not a whole number', async () => {
      for (const guests of ['0', '-1', '2.5', 'two', '']) {
        expect((await send('GET', `/listings?city=Lisbon&guests=${guests}`)).status).toBe(400);
      }
    });
  });

  describe('the stay', () => {
    it('accepts a stay of one night, and any longer one', async () => {
      const id = await listing({});
      expect(await found('?city=Lisbon&checkIn=2026-07-01&checkOut=2026-07-02')).toEqual([id]);
      expect(await found('?city=Lisbon&checkIn=2026-07-01&checkOut=2026-07-10&guests=2')).toEqual([id]);
    });

    it('refuses a check-in without a check-out, or a check-out without a check-in', async () => {
      expect((await send('GET', '/listings?city=Lisbon&checkIn=2026-07-01')).status).toBe(400);
      expect((await send('GET', '/listings?city=Lisbon&checkOut=2026-07-02')).status).toBe(400);
    });

    it('refuses a check-out on or before the check-in', async () => {
      expect((await send('GET', '/listings?city=Lisbon&checkIn=2026-07-01&checkOut=2026-07-01')).status).toBe(400);
      expect((await send('GET', '/listings?city=Lisbon&checkIn=2026-07-05&checkOut=2026-07-01')).status).toBe(400);
    });

    it('refuses a date that is not a real calendar date written YYYY-MM-DD', async () => {
      const bad = [
        ['2026-7-1', '2026-07-02'],
        ['2026-07-01', 'tomorrow'],
        ['2026-02-30', '2026-03-01'],
        ['2026-07-01T00:00:00Z', '2026-07-02'],
      ];
      for (const [checkIn, checkOut] of bad) {
        expect((await send('GET', `/listings?city=Lisbon&checkIn=${checkIn}&checkOut=${checkOut}`)).status).toBe(400);
      }
    });
  });

  describe('the order', () => {
    it('gives the lowest nightly price first', async () => {
      const dear = await listing({ nightlyPrice: 15000 });
      const cheap = await listing({ nightlyPrice: 9000 });
      expect(await found('?city=Lisbon')).toEqual([cheap, dear]);
    });

    it('gives the listing published first before one published after it, not the one created first', async () => {
      const createdFirst = await listing({ title: 'created first' }, 'draft');
      const publishedFirst = await listing({ title: 'published first' }, 'draft');
      await act(publishedFirst, 'publish');
      await new Promise(resolve => setTimeout(resolve, 5));
      await act(createdFirst, 'publish');
      expect(await found('?city=Lisbon')).toEqual([publishedFirst, createdFirst]);
    });

    it('keeps the first publication when a listing is suspended and published again', async () => {
      const first = await listing({ title: 'first' });
      await new Promise(resolve => setTimeout(resolve, 5));
      const second = await listing({ title: 'second' });
      await act(first, 'suspend');
      await act(first, 'publish');
      expect(await found('?city=Lisbon')).toEqual([first, second]);
    });

    it('then gives the lower id when the price and the publication are the same', async () => {
      const a = await listing({ title: 'a' });
      const b = await listing({ title: 'b' });
      setPublishedAt(a, '2026-01-01T00:00:00.000Z');
      setPublishedAt(b, '2026-01-01T00:00:00.000Z');
      expect(await found('?city=Lisbon')).toEqual([a, b].sort());
    });

    it('orders by price, then publication, then id, all together', async () => {
      const later = await listing({ nightlyPrice: 9000 });
      await new Promise(resolve => setTimeout(resolve, 5));
      const earlier = await listing({ nightlyPrice: 12000 });
      await new Promise(resolve => setTimeout(resolve, 5));
      const latest = await listing({ nightlyPrice: 12000 });
      expect(await found('?city=Lisbon')).toEqual([later, earlier, latest]);
    });
  });

  describe('a search that makes no sense', () => {
    it('is refused with 400 when there is no city', async () => {
      await listing({});
      expect((await send('GET', '/listings')).status).toBe(400);
      expect((await send('GET', '/listings?checkIn=2026-07-01&checkOut=2026-07-02')).status).toBe(400);
    });

    it('is refused with 400 when a parameter is given more than once', async () => {
      expect((await send('GET', '/listings?city=Lisbon&city=Porto')).status).toBe(400);
    });
  });
});
