import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-booking-mode-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db') });
  await app.start(0);
  started.push(app);
  return app;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

async function createListing(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

describe('the booking mode of a listing', () => {
  it('is instant until the host says otherwise, and the listing reads it', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await createListing(app, owner);

    const listing = (await (await send(app, 'GET', `/listings/${listingId}`, undefined, owner.token)).json()) as {
      bookingMode: string;
    };
    expect(listing.bookingMode).toBe('instant');
  });

  it('is set by the host to request or back to instant, and the listing reads the change', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await createListing(app, owner);

    const asRequest = await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token);
    expect(asRequest.status).toBe(200);
    expect(((await asRequest.json()) as { bookingMode: string }).bookingMode).toBe('request');
    const read = (await (await send(app, 'GET', `/listings/${listingId}`, undefined, owner.token)).json()) as {
      bookingMode: string;
    };
    expect(read.bookingMode).toBe('request');

    const backToInstant = await send(
      app,
      'PUT',
      `/listings/${listingId}/booking-mode`,
      { mode: 'instant' },
      owner.token,
    );
    expect(backToInstant.status).toBe(200);
    expect(((await backToInstant.json()) as { bookingMode: string }).bookingMode).toBe('instant');
  });

  it('can change in every state a listing can be changed in: draft, published, suspended', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await createListing(app, owner);

    const mode = (mode: string) => send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode }, owner.token);
    expect((await mode('request')).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${listingId}/publish`, undefined, owner.token)).status).toBe(200);
    expect((await mode('instant')).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, owner.token)).status).toBe(200);
    expect((await mode('request')).status).toBe(200);
  });

  it('refuses a mode that is neither instant nor request', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await createListing(app, owner);

    const response = await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'later' }, owner.token);
    expect(response.status).toBe(422);
    expect(((await response.json()) as { message: string }).message).toBe(
      'the booking mode is one of instant, request',
    );
    expect((await send(app, 'PUT', `/listings/${listingId}/booking-mode`, {}, owner.token)).status).toBe(400);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);
  });

  it('is set only by the host of the listing: another host is refused as a host, a traveller too, and a signed-out caller is refused', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const otherHost = await account(app, 'otherhost@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await createListing(app, owner);
    expect((await send(app, 'POST', `/listings/${listingId}/publish`, undefined, owner.token)).status).toBe(200);

    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, otherHost.token)).status,
    ).toBe(403);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, traveller.token)).status,
    ).toBe(403);
    expect((await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' })).status).toBe(401);
  });

  it('is hidden from another host while the listing is a draft, as the listing is', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const otherHost = await account(app, 'otherhost@example.com', ['host']);
    const listingId = await createListing(app, owner);

    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, otherHost.token)).status,
    ).toBe(404);
  });

  it('cannot change once the listing is archived, as no other part of a listing can', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await createListing(app, owner);
    expect((await send(app, 'POST', `/listings/${listingId}/archive`, undefined, owner.token)).status).toBe(200);

    const response = await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token);
    expect(response.status).toBe(409);
  });
});
