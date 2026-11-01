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
const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` for the day `days` after today, in UTC. A stay must start within a listing's booking window, from today on. */
const dayFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
/** The check-in and check-out of a stay of `nights` nights starting `days` from today, as a query string. */
const stayFromToday = (days: number, nights: number): string =>
  `checkIn=${dayFromToday(days)}&checkOut=${dayFromToday(days + nights)}`;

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
          discounts: { weeklyPercent: 0, monthlyPercent: 0 },
          bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
          arrivalDays: {
            checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
            checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
          },
          location: null,
          organisationId: null,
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
      expect(await found(`?city=Lisbon&${stayFromToday(10, 1)}`)).toEqual([id]);
      expect(await found(`?city=Lisbon&${stayFromToday(10, 9)}&guests=2`)).toEqual([id]);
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

  describe('the filters', () => {
    /** The host declares the amenities of a listing. */
    const setAmenities = (id: string, amenities: string[]) =>
      send('PUT', `/listings/${id}/amenities`, { amenities }, host.token);

    /** The host declares the house rules of a listing, with the check-in and check-out times as they are by default. */
    const setPets = (id: string, pets: boolean) =>
      send(
        'PUT',
        `/listings/${id}/house-rules`,
        { pets, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        host.token,
      );

    describe('the highest nightly price', () => {
      it('keeps the listings whose nightly price is at most the price asked, the equal one included', async () => {
        const cheap = await listing({ nightlyPrice: 9000 });
        const same = await listing({ nightlyPrice: 12000 });
        await listing({ nightlyPrice: 12001 });
        expect(await found('?city=Lisbon&maxPrice=12000')).toEqual([cheap, same]);
      });

      it('finds nothing when no listing is that cheap, and accepts 0', async () => {
        await listing({ nightlyPrice: 9000 });
        expect(await found('?city=Lisbon&maxPrice=8999')).toEqual([]);
        expect(await found('?city=Lisbon&maxPrice=0')).toEqual([]);
      });

      it('keeps the order of the search', async () => {
        const dear = await listing({ nightlyPrice: 11000 });
        const cheap = await listing({ nightlyPrice: 9000 });
        await listing({ nightlyPrice: 15000 });
        expect(await found('?city=Lisbon&maxPrice=11000')).toEqual([cheap, dear]);
      });

      it('is refused with 400 when it is below 0, or not a whole number of cents', async () => {
        for (const maxPrice of ['-1', '-100', '12.5', '1e4', 'cheap', '']) {
          expect((await send('GET', `/listings?city=Lisbon&maxPrice=${maxPrice}`)).status).toBe(400);
        }
      });
    });

    describe('the amenities', () => {
      it('keeps only the listings that have every amenity asked', async () => {
        const both = await listing({});
        const wifiOnly = await listing({});
        const none = await listing({});
        await setAmenities(both, ['wifi', 'pool', 'kitchen']);
        await setAmenities(wifiOnly, ['wifi']);
        await setAmenities(none, []);
        expect(await found('?city=Lisbon&amenities=wifi')).toEqual([both, wifiOnly]);
        expect(await found('?city=Lisbon&amenities=wifi,pool')).toEqual([both]);
        expect(await found('?city=Lisbon&amenities=wifi,pool,parking')).toEqual([]);
      });

      it('reads the names as a comma-separated list, whatever the spaces around them and whatever order', async () => {
        const id = await listing({});
        await setAmenities(id, ['pool', 'wifi']);
        expect(await found('?city=Lisbon&amenities=pool,wifi')).toEqual([id]);
        expect(await found('?city=Lisbon&amenities=wifi,%20pool')).toEqual([id]);
        expect(await found('?city=Lisbon&amenities=wifi,wifi')).toEqual([id]);
      });

      it('keeps the order of the search', async () => {
        const dear = await listing({ nightlyPrice: 15000 });
        const cheap = await listing({ nightlyPrice: 9000 });
        await setAmenities(dear, ['wifi']);
        await setAmenities(cheap, ['wifi']);
        expect(await found('?city=Lisbon&amenities=wifi')).toEqual([cheap, dear]);
      });

      it('is refused with 400 when a name is not an amenity, or one of the names is empty', async () => {
        for (const amenities of ['jacuzzi', 'wifi,jacuzzi', 'wifi,', ',wifi', '', 'Wifi']) {
          expect((await send('GET', `/listings?city=Lisbon&amenities=${amenities}`)).status).toBe(400);
        }
      });
    });

    describe('pets', () => {
      it('keeps only the listings that allow pets when pets is true', async () => {
        const allowed = await listing({});
        await listing({});
        await setPets(allowed, true);
        expect(await found('?city=Lisbon&pets=true')).toEqual([allowed]);
      });

      it('filters nothing when pets is false or absent', async () => {
        const allowed = await listing({});
        const refused = await listing({});
        await setPets(allowed, true);
        expect(await found('?city=Lisbon&pets=false')).toEqual([allowed, refused]);
        expect(await found('?city=Lisbon')).toEqual([allowed, refused]);
      });

      it('is refused with 400 when pets is anything but true or false', async () => {
        for (const pets of ['yes', '1', 'TRUE', '']) {
          expect((await send('GET', `/listings?city=Lisbon&pets=${pets}`)).status).toBe(400);
        }
      });
    });

    it('leaves out a listing that fails any one filter, and keeps one that passes them all', async () => {
      const passes = await listing({ nightlyPrice: 9000, capacity: 2 });
      await setAmenities(passes, ['wifi', 'parking']);
      await setPets(passes, true);
      const dear = await listing({ nightlyPrice: 20000 });
      await setAmenities(dear, ['wifi', 'parking']);
      await setPets(dear, true);
      const noPets = await listing({ nightlyPrice: 9000 });
      await setAmenities(noPets, ['wifi', 'parking']);
      const noAmenity = await listing({ nightlyPrice: 9000 });
      await setAmenities(noAmenity, ['wifi']);
      await setPets(noAmenity, true);

      expect(
        await found(`?city=Lisbon&guests=2&maxPrice=10000&amenities=wifi,parking&pets=true&${stayFromToday(10, 2)}`),
      ).toEqual([passes]);
    });

    it('is refused with 400 when a filter is given more than once', async () => {
      expect((await send('GET', '/listings?city=Lisbon&maxPrice=1&maxPrice=2')).status).toBe(400);
      expect((await send('GET', '/listings?city=Lisbon&amenities=wifi&amenities=pool')).status).toBe(400);
      expect((await send('GET', '/listings?city=Lisbon&pets=true&pets=true')).status).toBe(400);
    });
  });

  describe('the area', () => {
    /** The host places a listing on the map. */
    const place = (id: string, latitude: number, longitude: number) =>
      send('PUT', `/listings/${id}/location`, { latitude, longitude }, host.token);

    /** A search for the box, written as the query string. */
    const inBox = (south: number, west: number, north: number, east: number, rest = '') =>
      `?south=${south}&west=${west}&north=${north}&east=${east}${rest}`;

    it('finds the published listings placed inside the box, its edges included', async () => {
      const inside = await listing({ city: 'Lisbon' });
      await place(inside, 38.7, -9.15);
      const corner = await listing({ city: 'Porto' });
      await place(corner, 38.5, -9.5);
      const outside = await listing({ city: 'Faro' });
      await place(outside, 38.9, -9.15);
      expect((await found(inBox(38.5, -9.5, 38.8, -9.1))).sort()).toEqual([inside, corner].sort());
    });

    it('finds by an area alone, with no city, in any city', async () => {
      const lisbon = await listing({ city: 'Lisbon' });
      await place(lisbon, 38.7, -9.15);
      const porto = await listing({ city: 'Porto' });
      await place(porto, 41.15, -8.61);
      expect(await found(inBox(38, -10, 39, -9))).toEqual([lisbon]);
      expect((await found(inBox(-90, -180, 90, 180))).sort()).toEqual([lisbon, porto].sort());
    });

    it('finds the listings in the area that are also in the city when both are given', async () => {
      const lisbon = await listing({ city: 'Lisbon' });
      await place(lisbon, 38.7, -9.15);
      const porto = await listing({ city: 'Porto' });
      await place(porto, 38.7, -9.15);
      expect(await found(inBox(38, -10, 39, -9, '&city=Lisbon'))).toEqual([lisbon]);
      expect(await found(inBox(38, -10, 39, -9, '&city=Faro'))).toEqual([]);
    });

    it('never finds a listing with no location, even by a box that covers the whole world', async () => {
      await listing({});
      expect(await found(inBox(-90, -180, 90, 180))).toEqual([]);
    });

    it('finds a box whose south and north are the same latitude, or whose west and east are', async () => {
      const id = await listing({});
      await place(id, 38.7, -9.15);
      expect(await found(inBox(38.7, -10, 38.7, -9))).toEqual([id]);
      expect(await found(inBox(38, -9.15, 39, -9.15))).toEqual([id]);
    });

    it('leaves out a listing that is not published, and one placed outside the box', async () => {
      const suspended = await listing({}, 'suspended');
      await place(suspended, 38.7, -9.15);
      const draftPlaced = await listing({}, 'draft');
      await place(draftPlaced, 38.7, -9.15);
      expect(await found(inBox(38, -10, 39, -9))).toEqual([]);
    });

    it('keeps the order of the search, and applies the filters, the stay and the guests with the area', async () => {
      const dear = await listing({ nightlyPrice: 15000, capacity: 2 });
      await place(dear, 38.7, -9.15);
      const cheap = await listing({ nightlyPrice: 9000, capacity: 2 });
      await place(cheap, 38.8, -9.2);
      const tooSmall = await listing({ nightlyPrice: 8000, capacity: 1 });
      await place(tooSmall, 38.7, -9.1);
      await setAmenities(cheap, ['wifi']);
      await setAmenities(dear, ['wifi']);
      expect(await found(inBox(38, -10, 39, -9, '&guests=2&amenities=wifi&maxPrice=20000'))).toEqual([cheap, dear]);
      expect(await found(inBox(38, -10, 39, -9, '&maxPrice=10000'))).toEqual([tooSmall, cheap]);
      expect(await found(inBox(38, -10, 39, -9, `&${stayFromToday(10, 2)}`))).toEqual([tooSmall, cheap, dear]);
    });

    /** The host declares the amenities of a listing. */
    const setAmenities = (id: string, amenities: string[]) =>
      send('PUT', `/listings/${id}/amenities`, { amenities }, host.token);

    it('is refused with 400 when only some of the four edges are given', async () => {
      await listing({});
      expect((await send('GET', '/listings?city=Lisbon&south=38&north=39&west=-10')).status).toBe(400);
      expect((await send('GET', '/listings?south=38&north=39&west=-10')).status).toBe(400);
      expect((await send('GET', '/listings?south=38')).status).toBe(400);
    });

    it('is refused with 400 when there is neither a city nor an area', async () => {
      await listing({});
      expect((await send('GET', '/listings?guests=2')).status).toBe(400);
    });

    it('is refused with 400 when an edge is not a number, or is given more than once', async () => {
      for (const south of ['', 'north', '38,5', '1e1', '--1', '38 ', 'NaN', 'Infinity']) {
        expect((await send('GET', `/listings${inBox(0, 0, 0, 0).replace('south=0', `south=${south}`)}`)).status).toBe(
          400,
        );
      }
      expect((await send('GET', `/listings${inBox(38, -10, 39, -9)}&south=38`)).status).toBe(400);
    });

    it('is refused with 400 when a latitude is out of -90 to 90, or a longitude out of -180 to 180', async () => {
      expect((await send('GET', `/listings${inBox(-90.5, -10, 39, -9)}`)).status).toBe(400);
      expect((await send('GET', `/listings${inBox(38, -10, 90.5, -9)}`)).status).toBe(400);
      expect((await send('GET', `/listings${inBox(38, -180.5, 39, -9)}`)).status).toBe(400);
      expect((await send('GET', `/listings${inBox(38, -10, 39, 181)}`)).status).toBe(400);
    });

    it('is refused with 400 when the south is above the north, or the west is east of the east', async () => {
      expect((await send('GET', `/listings${inBox(39, -10, 38, -9)}`)).status).toBe(400);
      expect((await send('GET', `/listings${inBox(38, -9, 39, -10)}`)).status).toBe(400);
    });

    it('accepts the edges of the ranges themselves', async () => {
      expect((await send('GET', `/listings${inBox(-90, -180, 90, 180)}`)).status).toBe(200);
    });
  });
});
