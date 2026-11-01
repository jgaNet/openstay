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

describe('the tourist tax', () => {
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
  const setTax = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/tourist-tax`, body, signed.token);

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

  it('is 0 until the host declares one, and a listing shows it', async () => {
    const id = (await create()).body.id;
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.touristTax).toBe(0);
  });

  it('is declared per guest and per night, in cents, and the listing answers with it', async () => {
    const id = (await create()).body.id;
    const reply = await setTax(id, { perGuestPerNight: 350 });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ id, touristTax: 350, ...description, status: 'draft' });
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.touristTax).toBe(350);
  });

  it('is replaced by a later declaration, and can be declared as 0 again', async () => {
    const id = (await create()).body.id;
    await setTax(id, { perGuestPerNight: 350 });
    await setTax(id, { perGuestPerNight: 500 });
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.touristTax).toBe(500);
    await setTax(id, { perGuestPerNight: 0 });
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.touristTax).toBe(0);
  });

  it('does not change the description, the status or the stay limits', async () => {
    const id = await listingIn('published');
    await send('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 5 }, host.token);
    await setTax(id, { perGuestPerNight: 200 });
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
      ...description,
      status: 'published',
      minNights: 2,
      maxNights: 5,
      touristTax: 200,
    });
  });

  it('refuses a value that is not a number with 400, and one that is not whole cents, 0 or more, with 422', async () => {
    const id = (await create()).body.id;
    expect((await setTax(id, { perGuestPerNight: '350' })).status).toBe(400);
    expect((await setTax(id, {})).status).toBe(400);
    expect((await setTax(id, ['350'])).status).toBe(400);
    expect((await setTax(id, { perGuestPerNight: -1 })).status).toBe(422);
    expect((await setTax(id, { perGuestPerNight: 1.5 })).status).toBe(422);
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.touristTax).toBe(0);
  });

  it('is changed only by the host of the listing, signed in', async () => {
    const published = await listingIn('published');
    expect((await send('PUT', `/listings/${published}/tourist-tax`, { perGuestPerNight: 1 })).status).toBe(401);
    expect((await setTax(published, { perGuestPerNight: 1 }, otherHost)).status).toBe(403);
    expect((await setTax(published, { perGuestPerNight: 1 }, traveller)).status).toBe(403);
    expect((await setTax('no-such-listing', { perGuestPerNight: 1 })).status).toBe(404);
  });

  it('is not changed on a draft by someone other than its host, who sees no such listing', async () => {
    const draft = await listingIn('draft');
    expect((await setTax(draft, { perGuestPerNight: 1 }, otherHost)).status).toBe(404);
  });

  it('is refused on an archived listing with 409', async () => {
    const archived = await listingIn('archived');
    expect((await setTax(archived, { perGuestPerNight: 1 })).status).toBe(409);
    expect((await send('GET', `/listings/${archived}`, undefined, host.token)).body.touristTax).toBe(0);
  });

  it('is kept across a restart on the same file', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-tax-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      const id = (await create()).body.id;
      await setTax(id, { perGuestPerNight: 420 });
      await app.stop();

      app = await start(databasePath);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.touristTax).toBe(420);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('is 0 for a listing made before the tourist tax was kept', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-tax-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      const id = (await create()).body.id;
      await app.stop();

      // Takes the column away again, as a database from before it existed has it.
      const db = new DatabaseSync(databasePath);
      db.exec('ALTER TABLE listings DROP COLUMN tourist_tax;');
      db.close();

      app = await start(databasePath);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.touristTax).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
