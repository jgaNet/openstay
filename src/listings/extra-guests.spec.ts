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
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('the extra-guest fee', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let manager: Signed;
  let viewer: Signed;
  let traveller: Signed;
  let organisation: string;

  async function start(databaseUrl: string): Promise<Application> {
    const started = await createApplication({ databaseUrl });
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
  const setExtra = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/extra-guests`, body, signed.token);
  const read = (id: string, token: string | undefined = host.token) => send('GET', `/listings/${id}`, undefined, token);

  async function listingIn(status: 'draft' | 'published' | 'archived', signed: Signed = host): Promise<string> {
    const id = (await create(signed)).body.id;
    if (status === 'published') await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    if (status === 'archived') await send('POST', `/listings/${id}/archive`, undefined, signed.token);
    return id;
  }

  /** A draft of the host's, moved into the organisation, so that its manager may change it. */
  async function listingInOrganisation(): Promise<string> {
    const id = (await create()).body.id;
    expect(
      (await send('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, host.token)).status,
    ).toBe(200);
    return id;
  }

  beforeEach(async () => {
    app = await start(await testDatabaseUrl());
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    manager = await signIn('manager@example.com', ['host']);
    viewer = await signIn('viewer@example.com', ['traveller']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    organisation = (await send('POST', '/organisations', { name: 'Coastal Stays' }, host.token)).body.id;
    expect(
      (
        await send(
          'POST',
          `/organisations/${organisation}/members`,
          { email: 'manager@example.com', role: 'manager' },
          host.token,
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await send(
          'POST',
          `/organisations/${organisation}/members`,
          { email: 'viewer@example.com', role: 'viewer' },
          host.token,
        )
      ).status,
    ).toBe(201);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('is null until the host sets it, and a listing shows it', async () => {
    const id = (await create()).body.id;
    expect((await read(id)).body.extraGuests).toBeNull();
  });

  it('is declared as the guests included and the fee, both at once, and the listing answers with them', async () => {
    const id = (await create()).body.id;
    const reply = await setExtra(id, { fromGuests: 2, perGuestPerNight: 1500 });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      id,
      ...description,
      status: 'draft',
      extraGuests: { fromGuests: 2, perGuestPerNight: 1500 },
    });
    expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
  });

  it('is replaced by a later declaration, and a fee of 0 is a declaration too', async () => {
    const id = (await create()).body.id;
    await setExtra(id, { fromGuests: 2, perGuestPerNight: 1500 });
    await setExtra(id, { fromGuests: 3, perGuestPerNight: 800 });
    expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 3, perGuestPerNight: 800 });
    await setExtra(id, { fromGuests: 3, perGuestPerNight: 0 });
    expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 3, perGuestPerNight: 0 });
  });

  it('accept 1 and 20 as the fewest and the most guests included', async () => {
    const id = (await create()).body.id;
    expect((await setExtra(id, { fromGuests: 1, perGuestPerNight: 100 })).status).toBe(200);
    expect((await setExtra(id, { fromGuests: 20, perGuestPerNight: 100 })).status).toBe(200);
    expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 20, perGuestPerNight: 100 });
  });

  it('do not change the description, the status or the discounts', async () => {
    const id = await listingIn('published');
    await send('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 20 }, host.token);
    await setExtra(id, { fromGuests: 2, perGuestPerNight: 1500 });
    expect((await read(id)).body).toMatchObject({
      ...description,
      status: 'published',
      discounts: { weeklyPercent: 10, monthlyPercent: 20 },
      extraGuests: { fromGuests: 2, perGuestPerNight: 1500 },
    });
  });

  it('refuse a body that is not an object, or a value that is not a number, with 400', async () => {
    const id = (await create()).body.id;
    expect((await setExtra(id, ['2', '1500'])).status).toBe(400);
    expect((await setExtra(id, { fromGuests: 2 })).status).toBe(400);
    expect((await setExtra(id, { fromGuests: '2', perGuestPerNight: 1500 })).status).toBe(400);
    expect((await setExtra(id, { fromGuests: 2, perGuestPerNight: null })).status).toBe(400);
    expect((await read(id)).body.extraGuests).toBeNull();
  });

  it('refuse guests included that are not a whole number from 1 to 20, and a fee that is not whole cents, 0 or more, with 422', async () => {
    const id = (await create()).body.id;
    await setExtra(id, { fromGuests: 2, perGuestPerNight: 1500 });
    expect((await setExtra(id, { fromGuests: 0, perGuestPerNight: 1500 })).status).toBe(422);
    expect((await setExtra(id, { fromGuests: 21, perGuestPerNight: 1500 })).status).toBe(422);
    expect((await setExtra(id, { fromGuests: 2.5, perGuestPerNight: 1500 })).status).toBe(422);
    expect((await setExtra(id, { fromGuests: 2, perGuestPerNight: -1 })).status).toBe(422);
    expect((await setExtra(id, { fromGuests: 2, perGuestPerNight: 15.5 })).status).toBe(422);
    expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
  });

  it('are changed only by the host of the listing or a manager of its organisation, signed in', async () => {
    const published = await listingIn('published');
    const body = { fromGuests: 2, perGuestPerNight: 1500 };
    expect((await send('PUT', `/listings/${published}/extra-guests`, body)).status).toBe(401);
    expect((await setExtra(published, body, otherHost)).status).toBe(403);
    expect((await setExtra(published, body, traveller)).status).toBe(403);
    expect((await setExtra('no-such-listing', body)).status).toBe(404);
  });

  it('are changed by a manager of the organisation the listing is in, but not by a viewer of it', async () => {
    const id = await listingInOrganisation();
    const body = { fromGuests: 2, perGuestPerNight: 1500 };
    expect((await setExtra(id, body, viewer)).status).toBe(403);
    expect((await read(id)).body.extraGuests).toBeNull();
    expect((await setExtra(id, body, manager)).status).toBe(200);
    expect((await read(id)).body.extraGuests).toEqual(body);
  });

  it('are not changed on a draft by someone other than its host, who sees no such listing', async () => {
    const draft = await listingIn('draft');
    expect((await setExtra(draft, { fromGuests: 2, perGuestPerNight: 1500 }, otherHost)).status).toBe(404);
  });

  it('are refused on an archived listing with 409', async () => {
    const archived = await listingIn('archived');
    expect((await setExtra(archived, { fromGuests: 2, perGuestPerNight: 1500 })).status).toBe(409);
    expect((await read(archived)).body.extraGuests).toBeNull();
  });

  it('are kept across a restart on the same file', async () => {
    const databaseUrl = await testDatabaseUrl();
    await app.stop();
    app = await start(databaseUrl);
    host = await signIn('host@example.com', ['host']);
    const id = (await create()).body.id;
    await setExtra(id, { fromGuests: 3, perGuestPerNight: 900 });
    await app.stop();

    app = await start(databaseUrl);
    expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 3, perGuestPerNight: 900 });
  });
});
