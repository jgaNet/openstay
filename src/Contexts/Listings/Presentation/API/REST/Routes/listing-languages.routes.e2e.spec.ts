import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A listing in several languages, over HTTP (feature 85): a host writes its title and description in each language, a reader is
 * answered in the best match for their Accept-Language, and the default language is changed only to one with a text in it.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function accountWith(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId, undefined);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string }; error?: unknown };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** A published listing of a host, in English. */
async function publishedListing(host: string): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A flat by the harbour',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 12000,
      cleaningFee: 3000,
      cancellationPolicy: 'moderate',
    },
    host,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host);
  return id;
}

describe('PUT /v1/listings/{id}/translations/{lang}', () => {
  it('writes a listing in French, and each reader is answered in the best match for their Accept-Language', async () => {
    const host = await accountWith('host.languages.read@example.com', ['host']);
    const id = await publishedListing(host);

    const written = await command(
      'PUT',
      `/listings/${id}/translations/FR`,
      { title: 'Un appartement au port', description: 'Calme et lumineux' },
      host,
    );
    expect(written.status).toBe('SUCCESS');

    const inFrench = await (
      await request('GET', `/listings/${id}`, undefined, undefined, { 'accept-language': 'fr-CH, en;q=0.5' })
    ).json();
    expect(inFrench).toMatchObject({
      id,
      title: 'Un appartement au port',
      description: 'Calme et lumineux',
      language: 'fr',
      defaultLanguage: 'en',
    });

    const asDefault = await (await request('GET', `/listings/${id}`)).json();
    expect(asDefault).toMatchObject({
      title: 'A flat by the harbour',
      description: '',
      language: 'en',
      defaultLanguage: 'en',
    });

    const texts = await (await request('GET', `/listings/${id}/translations`)).json();
    expect(texts).toEqual([
      { language: 'en', title: 'A flat by the harbour', description: '' },
      { language: 'fr', title: 'Un appartement au port', description: 'Calme et lumineux' },
    ]);
  });

  it('refuses a language that is not a tag, and a stranger who writes, as the operation error', async () => {
    const host = await accountWith('host.languages.refuse@example.com', ['host']);
    const stranger = await accountWith('traveller.languages@example.com', ['traveller']);
    const id = await publishedListing(host);

    expect(
      await command('PUT', `/listings/${id}/translations/english`, { title: 'Hi', description: '' }, host),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidLanguage' });
    expect(
      await command('PUT', `/listings/${id}/translations/fr`, { title: 'Hi', description: '' }, stranger),
    ).toMatchObject({ status: 'ERROR', error: 'NotYourListing' });
  });

  it('answers 400 when the body is missing a field, which is a shape and not a value', async () => {
    const host = await accountWith('host.languages.shape@example.com', ['host']);
    const id = await publishedListing(host);

    expect((await request('PUT', `/listings/${id}/translations/fr`, { title: 'Un' }, host)).status).toBe(400);
  });
});

describe('PUT /v1/listings/{id}/default-language', () => {
  it('makes a language the default only once the listing has a text in it, and keeps the former default as a translation', async () => {
    const host = await accountWith('host.languages.default@example.com', ['host']);
    const id = await publishedListing(host);
    await command('PUT', `/listings/${id}/translations/fr`, { title: 'Un appartement', description: 'Bien' }, host);

    expect(await command('PUT', `/listings/${id}/default-language`, { language: 'de' }, host)).toMatchObject({
      status: 'ERROR',
      error: 'NoTextInLanguage',
    });
    expect(await command('PUT', `/listings/${id}/default-language`, { language: 'fr' }, host)).toMatchObject({
      status: 'SUCCESS',
    });

    const listing = await (await request('GET', `/listings/${id}`)).json();
    expect(listing).toMatchObject({
      title: 'Un appartement',
      description: 'Bien',
      language: 'fr',
      defaultLanguage: 'fr',
    });
    expect(await (await request('GET', `/listings/${id}/translations`)).json()).toEqual([
      { language: 'en', title: 'A flat by the harbour', description: '' },
      { language: 'fr', title: 'Un appartement', description: 'Bien' },
    ]);
  });

  it('answers 404 for the translations of a listing that does not exist', async () => {
    expect((await request('GET', '/listings/does-not-exist/translations')).status).toBe(404);
  });
});

describe('Accounts → Listings', () => {
  it('moves a listing into an organisation made in Accounts, by the id that request answered, and reads it in a language there', async () => {
    const host = await accountWith('host.languages.organisation@example.com', ['host']);
    const organisation = (await command('POST', '/organisations', { name: 'Casa Azul' }, host)).result!.id;
    const id = await publishedListing(host);

    expect(
      await command('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, host),
    ).toMatchObject({ status: 'SUCCESS' });
    expect(
      await command('PUT', `/listings/${id}/translations/fr`, { title: 'Un appartement', description: '' }, host),
    ).toMatchObject({ status: 'SUCCESS' });

    const read = await (
      await request('GET', `/listings/${id}`, undefined, undefined, { 'accept-language': 'fr' })
    ).json();
    expect(read).toMatchObject({ id, organisationId: organisation, title: 'Un appartement', language: 'fr' });
  });
});
