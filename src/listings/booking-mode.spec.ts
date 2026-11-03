import { testDatabaseUrl } from '../testing/test-database';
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

describe('the booking mode of a listing', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function start(): Promise<Application> {
    const started = await createApplication({ databaseUrl: await testDatabaseUrl() });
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

  async function draftListing(signed: Signed = host): Promise<string> {
    return (await send('POST', '/listings', description, signed.token)).body.id;
  }

  async function publishedListing(signed: Signed = host): Promise<string> {
    const id = await draftListing(signed);
    await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    return id;
  }

  const setMode = (listingId: string, body: unknown, token: string | undefined = host.token) =>
    send('PUT', `/listings/${listingId}/booking-mode`, body, token);

  beforeEach(async () => {
    app = await start();
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('is instant until the host says otherwise, and the listing says so', async () => {
    const id = await publishedListing();
    expect((await send('GET', `/listings/${id}`)).body.bookingMode).toBe('instant');
    const draft = await draftListing();
    expect((await send('GET', `/listings/${draft}`, undefined, host.token)).body.bookingMode).toBe('instant');
  });

  it('is set to request or instant by its host, and the listing answers with its new mode', async () => {
    const id = await publishedListing();

    const asRequest = await setMode(id, { mode: 'request' });
    expect(asRequest.status).toBe(200);
    expect(asRequest.body.id).toBe(id);
    expect(asRequest.body.bookingMode).toBe('request');
    expect((await send('GET', `/listings/${id}`)).body.bookingMode).toBe('request');

    expect((await setMode(id, { mode: 'instant' })).body.bookingMode).toBe('instant');
    expect((await send('GET', `/listings/${id}`)).body.bookingMode).toBe('instant');
  });

  it('can be changed while the listing is a draft, published or suspended, but not once it is archived', async () => {
    const draft = await draftListing();
    expect((await setMode(draft, { mode: 'request' })).status).toBe(200);

    const suspended = await publishedListing();
    await send('POST', `/listings/${suspended}/suspend`, undefined, host.token);
    expect((await setMode(suspended, { mode: 'request' })).status).toBe(200);

    const archived = await publishedListing();
    await send('POST', `/listings/${archived}/archive`, undefined, host.token);
    expect((await setMode(archived, { mode: 'request' })).status).toBe(409);
    expect((await send('GET', `/listings/${archived}`, undefined, host.token)).body.bookingMode).toBe('instant');
  });

  it('refuses a mode that is neither instant nor request with 422, and a value of the wrong JSON type with 400', async () => {
    const id = await publishedListing();
    expect((await setMode(id, { mode: 'maybe' })).status).toBe(422);
    expect((await setMode(id, { mode: 'Request' })).status).toBe(422);
    expect((await setMode(id, { mode: 1 })).status).toBe(400);
    expect((await setMode(id, {})).status).toBe(400);
    expect((await setMode(id, ['request'])).status).toBe(400);
    expect((await setMode(id, undefined)).status).toBe(400);
    expect((await send('GET', `/listings/${id}`)).body.bookingMode).toBe('instant');
  });

  it('is refused to anyone but the host of the listing: 401 when not signed in, 403 to another user of a published listing, as if it did not exist for another host of a draft', async () => {
    const published = await publishedListing();
    const draft = await draftListing();

    const signedOut = await send('PUT', `/listings/${published}/booking-mode`, { mode: 'request' });
    expect(signedOut.status).toBe(401);
    expect((await setMode(published, { mode: 'request' }, traveller.token)).status).toBe(403);
    expect((await setMode(published, { mode: 'request' }, otherHost.token)).status).toBe(403);
    expect((await setMode(draft, { mode: 'request' }, otherHost.token)).status).toBe(404);
    expect((await setMode('no-such-listing', { mode: 'request' })).status).toBe(404);
    expect((await send('GET', `/listings/${published}`)).body.bookingMode).toBe('instant');
  });
});
