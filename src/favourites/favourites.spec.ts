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

describe('favourites', () => {
  let app: Application;
  let host: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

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

  async function draftListing(title = description.title): Promise<string> {
    return (await send('POST', '/listings', { ...description, title }, host.token)).body.id;
  }

  async function publishedListing(title = description.title): Promise<string> {
    const id = await draftListing(title);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  const save = (listingId: string, token: string | undefined = traveller.token) =>
    send('POST', `/listings/${listingId}/favourite`, undefined, token);
  const unsave = (listingId: string, token: string | undefined = traveller.token) =>
    send('POST', `/listings/${listingId}/unfavourite`, undefined, token);
  const favourites = (token: string | undefined = traveller.token) => send('GET', '/favourites', undefined, token);
  const idsOf = async (token?: string): Promise<string[]> =>
    (await favourites(token)).body.map((entry: { id: string }) => entry.id);

  beforeEach(async () => {
    app = await start();
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('other@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('needs a signed-in account for every favourite request', async () => {
    const id = await publishedListing();
    // Sent with no token at all, and with a token that belongs to no account.
    for (const token of [undefined, 'not-a-real-token']) {
      expect((await send('POST', `/listings/${id}/favourite`, undefined, token)).status).toBe(401);
      expect((await send('POST', `/listings/${id}/unfavourite`, undefined, token)).status).toBe(401);
      expect((await send('GET', '/favourites', undefined, token)).status).toBe(401);
    }
    expect(await idsOf(traveller.token)).toEqual([]);
  });

  it('saves a published listing, which the favourites list then shows with its details', async () => {
    const id = await publishedListing();
    expect((await save(id)).status).toBe(204);

    const list = await favourites();
    expect(list.status).toBe(200);
    expect(list.body).toEqual([{ id, title: 'Sunny loft', city: 'Lisbon', nightlyPrice: 12000, status: 'published' }]);
  });

  it('changes nothing when a listing already saved is saved again', async () => {
    const first = await publishedListing('First');
    const second = await publishedListing('Second');
    await save(first);
    await save(second);

    expect((await save(second)).status).toBe(204);
    expect(await idsOf()).toEqual([second, first]);
  });

  it('removes a saved listing, and changes nothing when the listing is not saved', async () => {
    const id = await publishedListing();
    const other = await publishedListing('Other');
    await save(id);
    await save(other);

    expect((await unsave(id)).status).toBe(204);
    expect(await idsOf()).toEqual([other]);

    expect((await unsave(id)).status).toBe(204);
    expect((await unsave('no-such-listing')).status).toBe(204);
    expect(await idsOf()).toEqual([other]);
  });

  it('refuses to save a listing that is not published, and never saves it', async () => {
    const draft = await draftListing('Draft');
    const suspended = await publishedListing('Suspended');
    await send('POST', `/listings/${suspended}/suspend`, undefined, host.token);
    const archived = await publishedListing('Archived');
    await send('POST', `/listings/${archived}/archive`, undefined, host.token);

    // The host sees their own draft, so it is refused as not published; the others do not see it at all.
    expect((await save(draft, host.token)).status).toBe(409);
    expect((await save(draft)).status).toBe(404);
    expect((await save(suspended)).status).toBe(404);
    expect((await save(archived)).status).toBe(404);
    expect((await save('no-such-listing')).status).toBe(404);
    expect((await save(suspended, host.token)).status).toBe(409);
    expect((await save(archived, host.token)).status).toBe(409);

    expect((await favourites()).body).toEqual([]);
    expect((await favourites(host.token)).body).toEqual([]);
  });

  it('keeps a listing suspended or archived since it was saved, with its state, and lets it be removed', async () => {
    const suspended = await publishedListing('Suspended');
    const archived = await publishedListing('Archived');
    await save(suspended);
    await save(archived);

    await send('POST', `/listings/${suspended}/suspend`, undefined, host.token);
    await send('POST', `/listings/${archived}/archive`, undefined, host.token);

    const list = (await favourites()).body as { id: string; status: string }[];
    expect(list.map(entry => [entry.id, entry.status])).toEqual([
      [archived, 'archived'],
      [suspended, 'suspended'],
    ]);

    // Saving it again is refused, as it is not published: the traveller does not see it now (404), the host does (409).
    // It stays saved, and can be removed.
    expect((await save(suspended)).status).toBe(404);
    expect((await save(suspended, host.token)).status).toBe(409);
    expect((await unsave(suspended)).status).toBe(204);
    expect(await idsOf()).toEqual([archived]);
  });

  it('shows a listing published again with its status as it is now', async () => {
    const id = await publishedListing();
    await save(id);
    await send('POST', `/listings/${id}/suspend`, undefined, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);

    expect((await favourites()).body[0].status).toBe('published');
  });

  it('lists the most recently saved first, and a listing saved again after it was removed comes first', async () => {
    const a = await publishedListing('A');
    const b = await publishedListing('B');
    const c = await publishedListing('C');
    await save(a);
    await save(b);
    await save(c);
    expect(await idsOf()).toEqual([c, b, a]);

    // Saving A again changes nothing, so A keeps its place.
    await save(a);
    expect(await idsOf()).toEqual([c, b, a]);

    // Removed and saved again, A is the most recently saved.
    await unsave(a);
    await save(a);
    expect(await idsOf()).toEqual([a, c, b]);
  });

  it('gives each account its own favourites only', async () => {
    const id = await publishedListing();
    const other = await publishedListing('Other');
    await save(id, traveller.token);
    await save(other, otherTraveller.token);

    expect(await idsOf(traveller.token)).toEqual([id]);
    expect(await idsOf(otherTraveller.token)).toEqual([other]);

    // Removing a listing from one account leaves the other account's saving of it.
    await save(id, otherTraveller.token);
    await unsave(id, traveller.token);
    expect(await idsOf(traveller.token)).toEqual([]);
    expect(await idsOf(otherTraveller.token)).toEqual([id, other]);
  });

  it('lets a host save a listing that is not theirs, as any signed-in account', async () => {
    const id = await publishedListing();
    expect((await save(id, host.token)).status).toBe(204);
    expect(await idsOf(host.token)).toEqual([id]);
    expect(await idsOf(traveller.token)).toEqual([]);
  });
});
