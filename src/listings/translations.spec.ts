import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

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
  email: string;
  token: string;
}

interface Text {
  language: string;
  title: string;
  description: string;
}

interface Listing extends Text {
  id: string;
  city: string;
  defaultLanguage: string;
  language: string;
  status: string;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl, adminEmails: 'admin@example.com' });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(
  app: Application,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  headers: Record<string, string> = {},
) {
  const all: Record<string, string> = { ...headers };
  if (body !== undefined) all['content-type'] = 'application/json';
  if (token !== undefined) all.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers: all,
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
  return { id, email, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);

async function draft(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing of the host, checked to be published. */
async function published(app: Application, owner: Account): Promise<string> {
  const id = await draft(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Reads a listing, as the account when given, in the languages of the header when given. */
async function read(app: Application, id: string, language?: string, token?: string): Promise<Listing> {
  const response = await send(app, 'GET', `/listings/${id}`, undefined, token, languageHeader(language));
  expect(response.status).toBe(200);
  return (await response.json()) as Listing;
}

function languageHeader(language: string | undefined): Record<string, string> {
  return language === undefined ? {} : { 'accept-language': language };
}

/** Writes the text of a listing in a language as the account, checked to be answered with the status given (200 by default). */
async function write(
  app: Application,
  owner: Account,
  id: string,
  language: string,
  text: { title: string; description: string },
  status = 200,
) {
  const response = await send(app, 'PUT', `/listings/${id}/translations/${language}`, text, owner.token);
  expect(response.status).toBe(status);
  return response;
}

async function texts(app: Application, id: string, token?: string): Promise<Text[]> {
  const response = await send(app, 'GET', `/listings/${id}/translations`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Text[];
}

async function searched(app: Application, language?: string): Promise<Listing[]> {
  const response = await send(app, 'GET', '/listings?city=Lisbon', undefined, undefined, languageHeader(language));
  expect(response.status).toBe(200);
  return (await response.json()) as Listing[];
}

describe('a listing in several languages', () => {
  it('is empty of description, in English, until its host writes it', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await draft(app, owner);

    expect(await read(app, id, 'fr', owner.token)).toMatchObject({
      title: DESCRIPTION.title,
      description: '',
      defaultLanguage: 'en',
      language: 'en',
    });
    expect(await texts(app, id, owner.token)).toEqual([{ language: 'en', title: DESCRIPTION.title, description: '' }]);
  });

  it('is read in the language of the header once its host writes that language', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'fr', { title: 'Loft du port', description: 'Vue sur le fleuve.' });

    expect(await read(app, id, 'fr-CH')).toMatchObject({
      title: 'Loft du port',
      description: 'Vue sur le fleuve.',
      defaultLanguage: 'en',
      language: 'fr',
    });
    expect(await read(app, id)).toMatchObject({ title: DESCRIPTION.title, language: 'en' });
    expect(await read(app, id, 'de')).toMatchObject({ title: DESCRIPTION.title, language: 'en' });
  });

  it('answers the best match of the header, as the request gives it: de-CH for it, de;q=0.8, fr;q=0.5', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'fr', { title: 'Loft du port', description: '' });
    await write(app, owner, id, 'de-CH', { title: 'Hafenloft', description: 'Am Fluss.' });

    expect(await read(app, id, 'it, de;q=0.8, fr;q=0.5')).toMatchObject({
      title: 'Hafenloft',
      description: 'Am Fluss.',
      language: 'de-CH',
    });
    expect(await read(app, id, 'it, de;q=0.8, fr;q=0.9')).toMatchObject({ title: 'Loft du port', language: 'fr' });
    expect(await read(app, id, 'de;q=0, fr;q=0')).toMatchObject({ title: DESCRIPTION.title, language: 'en' });
    expect(await read(app, id, '*')).toMatchObject({ language: 'en' });
  });

  it('falls back from a region to its language alone, then to another region in alphabetical order', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'fr-DE', { title: 'Loft allemand', description: '' });
    await write(app, owner, id, 'fr-BE', { title: 'Loft belge', description: '' });

    expect(await read(app, id, 'fr-CH')).toMatchObject({ title: 'Loft belge', language: 'fr-BE' });
    await write(app, owner, id, 'fr', { title: 'Loft français', description: '' });
    expect(await read(app, id, 'fr-CH')).toMatchObject({ title: 'Loft français', language: 'fr' });
    expect(await read(app, id, 'fr-BE')).toMatchObject({ title: 'Loft belge', language: 'fr-BE' });
  });

  it('keeps the tag in its form: the language in lower case and the region in capitals', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    const written = await write(app, owner, id, 'EN-gb', { title: 'Harbour flat', description: '' });

    expect(await written.json()).toEqual({ language: 'en-GB', title: 'Harbour flat', description: '' });
    expect(await texts(app, id)).toEqual([
      { language: 'en', title: DESCRIPTION.title, description: '' },
      { language: 'en-GB', title: 'Harbour flat', description: '' },
    ]);
    expect(await read(app, id, 'en-gb')).toMatchObject({ language: 'en-GB', title: 'Harbour flat' });
  });

  it('replaces the text of a language written again, title and description both', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'it', { title: 'Vecchio', description: 'Uno.' });
    await write(app, owner, id, 'it', { title: 'Nuovo', description: '' });

    expect(await texts(app, id)).toEqual([
      { language: 'en', title: DESCRIPTION.title, description: '' },
      { language: 'it', title: 'Nuovo', description: '' },
    ]);
  });

  it('keeps a description of 5,000 characters and refuses one longer, and keeps an empty one', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'es', { title: 'Loft', description: 'd'.repeat(5000) });
    expect((await read(app, id, 'es')).description).toHaveLength(5000);
    await write(app, owner, id, 'es', { title: 'Loft', description: 'd'.repeat(5001) }, 422);
    await write(app, owner, id, 'es', { title: 'Loft', description: '' });
    expect(await read(app, id, 'es')).toMatchObject({ description: '' });
  });

  it('refuses a title that is empty, only spaces or longer than 100 characters, and keeps one of 100', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'es', { title: '   ', description: '' }, 422);
    await write(app, owner, id, 'es', { title: 'x'.repeat(101), description: '' }, 422);
    await write(app, owner, id, 'es', { title: 'x'.repeat(100), description: '' });
    expect(await read(app, id, 'es')).toMatchObject({ title: 'x'.repeat(100) });
  });

  it('refuses a language that is not a tag, and a write that is not checked, changing nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    for (const language of ['english', 'e', 'en_GB', 'en-GBR']) {
      await write(app, owner, id, language, { title: 'Loft', description: '' }, 422);
    }
    expect(await texts(app, id)).toEqual([{ language: 'en', title: DESCRIPTION.title, description: '' }]);
  });

  it("writes the default language as the listing's own title and description, and PUT /listings/:id changes its title", async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'en', { title: 'Riverside loft', description: 'Close to the tram.' });
    expect(await read(app, id)).toMatchObject({
      title: 'Riverside loft',
      description: 'Close to the tram.',
      defaultLanguage: 'en',
    });
    expect(await texts(app, id)).toEqual([
      { language: 'en', title: 'Riverside loft', description: 'Close to the tram.' },
    ]);

    const renamed = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, title: 'Old town loft' }, owner.token);
    expect(renamed.status).toBe(200);
    expect(await read(app, id)).toMatchObject({ title: 'Old town loft', description: 'Close to the tram.' });
    expect(await texts(app, id)).toEqual([
      { language: 'en', title: 'Old town loft', description: 'Close to the tram.' },
    ]);
  });

  it('makes a language with a text the default: the listing takes its text, and the former default is kept as a translation', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'en', { title: 'Riverside loft', description: 'Close to the tram.' });
    await write(app, owner, id, 'fr', { title: 'Loft du port', description: 'Près du tram.' });

    const changed = await send(app, 'PUT', `/listings/${id}/default-language`, { language: 'FR' }, owner.token);
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({
      defaultLanguage: 'fr',
      title: 'Loft du port',
      description: 'Près du tram.',
    });
    expect(await read(app, id)).toMatchObject({
      title: 'Loft du port',
      description: 'Près du tram.',
      defaultLanguage: 'fr',
      language: 'fr',
    });
    expect(await read(app, id, 'en')).toMatchObject({ title: 'Riverside loft', language: 'en' });
    expect(await texts(app, id)).toEqual([
      { language: 'en', title: 'Riverside loft', description: 'Close to the tram.' },
      { language: 'fr', title: 'Loft du port', description: 'Près du tram.' },
    ]);
  });

  it('refuses a default language the listing has no text in, and a language that is not a tag, changing nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'fr', { title: 'Loft du port', description: '' });

    for (const language of ['de', 'deutsch']) {
      const response = await send(app, 'PUT', `/listings/${id}/default-language`, { language }, owner.token);
      expect(response.status).toBe(422);
    }
    expect(await read(app, id)).toMatchObject({ title: DESCRIPTION.title, defaultLanguage: 'en' });
  });

  it('makes the default language the default again without changing anything', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    const response = await send(app, 'PUT', `/listings/${id}/default-language`, { language: 'EN' }, owner.token);
    expect(response.status).toBe(200);
    expect(await read(app, id)).toMatchObject({ title: DESCRIPTION.title, defaultLanguage: 'en' });
  });

  it('answers every language a listing has a text in, the default included, in alphabetical order of tags', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'pt-BR', { title: 'Loft', description: '' });
    await write(app, owner, id, 'de', { title: 'Loft', description: '' });
    await write(app, owner, id, 'EN-gb', { title: 'Flat', description: '' });

    expect((await texts(app, id)).map(text => text.language)).toEqual(['de', 'en', 'en-GB', 'pt-BR']);
  });

  it('is read in translations by anyone who sees a published listing, and by its host alone while a draft', async () => {
    const app = await start();
    const owner = await host(app);
    const stranger = await host(app, 'stranger@example.com');
    const published1 = await published(app, owner);
    const draft1 = await draft(app, owner);

    expect(await texts(app, published1)).toEqual([{ language: 'en', title: DESCRIPTION.title, description: '' }]);
    expect((await send(app, 'GET', `/listings/${draft1}/translations`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', `/listings/${draft1}/translations`)).status).toBe(404);
    expect(await texts(app, draft1, owner.token)).toEqual([
      { language: 'en', title: DESCRIPTION.title, description: '' },
    ]);
  });

  it('is written by a manager of its organisation, but not by a viewer or a stranger', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const viewer = await account(app, 'viewer@example.com', ['traveller']);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const { id: organisationId } = (await created.json()) as { id: string };
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      const added = await send(
        app,
        'POST',
        `/organisations/${organisationId}/members`,
        { email: member.email, role },
        owner.token,
      );
      expect(added.status).toBe(201);
    }
    const id = await published(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${id}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);

    await write(app, manager, id, 'de', { title: 'Hafenloft', description: '' });
    await write(app, viewer, id, 'it', { title: 'Loft', description: '' }, 403);
    await write(app, stranger, id, 'it', { title: 'Loft', description: '' }, 403);
    expect((await send(app, 'PUT', `/listings/${id}/translations/it`, { title: 'Loft', description: '' })).status).toBe(
      401,
    );
    expect((await texts(app, id)).map(text => text.language)).toEqual(['de', 'en']);
  });

  it('is changed by no one once its listing is archived, and a listing it is not written for is 404', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await write(app, owner, id, 'fr', { title: 'Loft du port', description: '' });
    expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);

    await write(app, owner, id, 'fr', { title: 'Autre', description: '' }, 409);
    await write(app, owner, id, 'en', { title: 'Autre', description: '' }, 409);
    const changed = await send(app, 'PUT', `/listings/${id}/default-language`, { language: 'fr' }, owner.token);
    expect(changed.status).toBe(409);
    // An archived listing is seen by its host alone, so its texts are read as the host reads them.
    expect(await texts(app, id, owner.token)).toEqual([
      { language: 'en', title: DESCRIPTION.title, description: '' },
      { language: 'fr', title: 'Loft du port', description: '' },
    ]);

    await write(app, owner, 'no-such-listing', 'fr', { title: 'Loft', description: '' }, 404);
  });

  it('answers the search in the best language of the header, finding the same listings in the same order', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await published(app, owner);
    const second = await published(app, owner);
    const third = await published(app, owner);
    await write(app, owner, second, 'fr', { title: 'Loft du port', description: 'Au bord.' });
    await write(app, owner, third, 'de-CH', { title: 'Hafenloft', description: '' });

    const plain = await searched(app);
    const inFrench = await searched(app, 'fr');
    const inGerman = await searched(app, 'de-CH');

    expect(plain.map(listing => listing.id)).toEqual(expect.arrayContaining([first, second, third]));
    expect(inFrench.map(listing => listing.id)).toEqual(plain.map(listing => listing.id));
    expect(inGerman.map(listing => listing.id)).toEqual(plain.map(listing => listing.id));
    expect(inFrench.find(listing => listing.id === second)).toMatchObject({
      title: 'Loft du port',
      description: 'Au bord.',
      language: 'fr',
      defaultLanguage: 'en',
    });
    expect(inGerman.find(listing => listing.id === third)).toMatchObject({ title: 'Hafenloft', language: 'de-CH' });
    expect(inGerman.find(listing => listing.id === first)).toMatchObject({
      title: DESCRIPTION.title,
      language: 'en',
    });
  });
});
