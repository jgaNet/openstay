import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('the booking mode of a listing', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-booking-mode-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `mode${++accountCount}@example.com`;
    expect((await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } })).status).toBe(
      201,
    );
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  async function createdListing(token: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  const setMode = (token: string, id: string, body: unknown) =>
    request('PUT', `/listings/${id}/booking-mode`, { token, body });

  describe('reading and setting it', () => {
    it('is instant for a listing its host has not changed, and the listing reads it', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await request('GET', `/listings/${id}`, { token })).body.bookingMode).toBe('instant');
    });

    it('is set by its host to request, answering the listing, and read back as request', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const set = await setMode(token, id, { mode: 'request' });
      expect(set.status).toBe(200);
      expect(set.body).toMatchObject({ id, bookingMode: 'request' });
      expect((await request('GET', `/listings/${id}`, { token })).body.bookingMode).toBe('request');
    });

    it('goes back to instant when its host says so', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setMode(token, id, { mode: 'request' });
      expect((await setMode(token, id, { mode: 'instant' })).body.bookingMode).toBe('instant');
    });

    it('is the same whatever the state of the listing, but archived listings change no more', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await setMode(token, id, { mode: 'request' })).status).toBe(200); // draft
      await request('POST', `/listings/${id}/publish`, { token });
      expect((await setMode(token, id, { mode: 'instant' })).status).toBe(200); // published
      await request('POST', `/listings/${id}/suspend`, { token });
      expect((await setMode(token, id, { mode: 'request' })).status).toBe(200); // suspended
      await request('POST', `/listings/${id}/archive`, { token });
      const refused = await setMode(token, id, { mode: 'instant' });
      expect(refused.status).toBe(409);
      expect((await request('GET', `/listings/${id}`, { token })).body.bookingMode).toBe('request');
    });

    it('is not changed by an edit of the listing’s description', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setMode(token, id, { mode: 'request' });
      await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, title: 'Renamed' } });
      expect((await request('GET', `/listings/${id}`, { token })).body.bookingMode).toBe('request');
    });

    it('is shown to anyone who sees a published listing', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setMode(token, id, { mode: 'request' });
      await request('POST', `/listings/${id}/publish`, { token });
      expect((await request('GET', `/listings/${id}`)).body.bookingMode).toBe('request');
    });
  });

  describe('when it is refused', () => {
    it('refuses a mode that is neither instant nor request, with 422', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await setMode(token, id, { mode: 'later' })).status).toBe(422);
      expect((await setMode(token, id, { mode: 'REQUEST' })).status).toBe(422);
    });

    it('refuses a body without a mode, a mode that is not text, or a body that is not an object, with 400', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await setMode(token, id, {})).status).toBe(400);
      expect((await setMode(token, id, { mode: true })).status).toBe(400);
      expect((await setMode(token, id, ['request'])).status).toBe(400);
    });

    it('refuses someone who is not the host with 403, a listing they cannot see with 404, and no sign-in with 401', async () => {
      await start();
      const hostToken = await host();
      const otherHost = await host();
      const guest = await traveller();
      const published = await createdListing(hostToken);
      await request('POST', `/listings/${published}/publish`, { token: hostToken });
      const draft = await createdListing(hostToken);

      // A published listing is visible to everyone, so anyone but its host is refused as not its host.
      expect((await setMode(otherHost, published, { mode: 'request' })).status).toBe(403);
      expect((await setMode(guest, published, { mode: 'request' })).status).toBe(403);
      // A draft is visible only to its host.
      expect((await setMode(otherHost, draft, { mode: 'request' })).status).toBe(404);
      expect((await setMode(guest, draft, { mode: 'request' })).status).toBe(404);
      expect((await setMode(guest, 'no-such-listing', { mode: 'request' })).status).toBe(404);
      expect((await request('PUT', `/listings/${published}/booking-mode`, { body: { mode: 'request' } })).status).toBe(
        401,
      );
      expect((await request('GET', `/listings/${published}`, { token: hostToken })).body.bookingMode).toBe('instant');
    });

    it('leaves the mode as it was when refused', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setMode(await traveller(), id, { mode: 'request' });
      expect((await request('GET', `/listings/${id}`, { token })).body.bookingMode).toBe('instant');
    });
  });
});
