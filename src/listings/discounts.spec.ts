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

describe('the long-stay discounts', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function start(databasePath: string): Promise<Application> {
    const started = await createApplication({ databasePath });
    await started.start(0);
    return started;
  }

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
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  const create = (signed: Signed = host) => send('POST', '/listings', description, signed.token);
  const setDiscounts = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/discounts`, body, signed.token);
  const read = (id: string, token: string | undefined = host.token) => send('GET', `/listings/${id}`, undefined, token);

  async function listingIn(status: 'draft' | 'published' | 'archived', signed: Signed = host): Promise<string> {
    const id = (await create(signed)).body.id;
    if (status === 'published') await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    if (status === 'archived') await send('POST', `/listings/${id}/archive`, undefined, signed.token);
    return id;
  }

  beforeEach(async () => {
    app = await start(':memory:');
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('are 0 for both until the host declares them, and a listing shows them', async () => {
    const id = (await create()).body.id;
    expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('are declared as whole percentages, both at once, and the listing answers with them', async () => {
    const id = (await create()).body.id;
    const reply = await setDiscounts(id, { weeklyPercent: 10, monthlyPercent: 25 });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      id,
      ...description,
      status: 'draft',
      discounts: { weeklyPercent: 10, monthlyPercent: 25 },
    });
    expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 25 });
  });

  it('are replaced by a later declaration, and can be declared as 0 again', async () => {
    const id = (await create()).body.id;
    await setDiscounts(id, { weeklyPercent: 10, monthlyPercent: 25 });
    await setDiscounts(id, { weeklyPercent: 5, monthlyPercent: 15 });
    expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 5, monthlyPercent: 15 });
    await setDiscounts(id, { weeklyPercent: 0, monthlyPercent: 0 });
    expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('accept 0 and 50 as the lowest and the highest percentage', async () => {
    const id = (await create()).body.id;
    expect((await setDiscounts(id, { weeklyPercent: 0, monthlyPercent: 50 })).status).toBe(200);
    expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 50 });
  });

  it('do not change the description, the status or the stay limits', async () => {
    const id = await listingIn('published');
    await send('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 5 }, host.token);
    await setDiscounts(id, { weeklyPercent: 10, monthlyPercent: 20 });
    expect((await read(id)).body).toMatchObject({
      ...description,
      status: 'published',
      minNights: 2,
      maxNights: 5,
      discounts: { weeklyPercent: 10, monthlyPercent: 20 },
    });
  });

  it('refuse a body that is not an object, or a percentage that is not a number, with 400', async () => {
    const id = (await create()).body.id;
    expect((await setDiscounts(id, ['10', '20'])).status).toBe(400);
    expect((await setDiscounts(id, { weeklyPercent: 10 })).status).toBe(400);
    expect((await setDiscounts(id, { weeklyPercent: '10', monthlyPercent: 20 })).status).toBe(400);
    expect((await setDiscounts(id, { weeklyPercent: 10, monthlyPercent: null })).status).toBe(400);
    expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('refuse a percentage that is not a whole number from 0 to 50 with 422, and change nothing', async () => {
    const id = (await create()).body.id;
    await setDiscounts(id, { weeklyPercent: 10, monthlyPercent: 20 });
    expect((await setDiscounts(id, { weeklyPercent: 51, monthlyPercent: 20 })).status).toBe(422);
    expect((await setDiscounts(id, { weeklyPercent: 10, monthlyPercent: -1 })).status).toBe(422);
    expect((await setDiscounts(id, { weeklyPercent: 10.5, monthlyPercent: 20 })).status).toBe(422);
    expect((await setDiscounts(id, { weeklyPercent: 10, monthlyPercent: 100 })).status).toBe(422);
    expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 20 });
  });

  it('are changed only by the host of the listing, signed in', async () => {
    const published = await listingIn('published');
    const body = { weeklyPercent: 10, monthlyPercent: 20 };
    expect((await send('PUT', `/listings/${published}/discounts`, body)).status).toBe(401);
    expect((await setDiscounts(published, body, otherHost)).status).toBe(403);
    expect((await setDiscounts(published, body, traveller)).status).toBe(403);
    expect((await setDiscounts('no-such-listing', body)).status).toBe(404);
  });

  it('are not changed on a draft by someone other than its host, who sees no such listing', async () => {
    const draft = await listingIn('draft');
    expect((await setDiscounts(draft, { weeklyPercent: 10, monthlyPercent: 20 }, otherHost)).status).toBe(404);
  });

  it('are refused on an archived listing with 409', async () => {
    const archived = await listingIn('archived');
    expect((await setDiscounts(archived, { weeklyPercent: 10, monthlyPercent: 20 })).status).toBe(409);
    expect((await read(archived)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('are kept across a restart on the same file', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-discounts-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      const id = (await create()).body.id;
      await setDiscounts(id, { weeklyPercent: 12, monthlyPercent: 34 });
      await app.stop();

      app = await start(databasePath);
      expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 12, monthlyPercent: 34 });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('are 0 for both for a listing made before the discounts were kept', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-discounts-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      const id = (await create()).body.id;
      await app.stop();

      // Takes the columns away again, as a database from before they existed has it.
      const db = new DatabaseSync(databasePath);
      db.exec('ALTER TABLE listings DROP COLUMN weekly_discount_percent;');
      db.exec('ALTER TABLE listings DROP COLUMN monthly_discount_percent;');
      db.close();

      app = await start(databasePath);
      expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
