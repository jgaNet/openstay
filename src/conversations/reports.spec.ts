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
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n', 'latin1'), Buffer.alloc(64, 0x41)]);

interface Account {
  id: string;
  email: string;
  token: string;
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
  const app = await createApplication({ databaseUrl });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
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
  return { id, email, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

/** A published listing of the host. Each step is checked, so a set-up that is refused fails here. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A conversation of the traveller with the host of the listing, started with `text`. Answers its id. */
async function startConversation(app: Application, guest: Account, listingId: string, text: string): Promise<string> {
  const response = await send(app, 'POST', '/conversations', { listingId, text }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The message ids a conversation shows to the account, in order. */
async function shownTo(app: Application, id: string, token: string): Promise<string[]> {
  const response = await send(app, 'GET', `/conversations/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { messages: { id: string }[] }).messages.map(message => message.id);
}

/** The id of the message of the conversation with the text, as the account sees it. */
async function messageIdOf(app: Application, id: string, token: string, text: string): Promise<string> {
  const response = await send(app, 'GET', `/conversations/${id}`, undefined, token);
  const { messages } = (await response.json()) as { messages: { id: string; text: string }[] };
  const found = messages.find(message => message.text === text);
  expect(found).toBeDefined();
  return found!.id;
}

async function report(
  app: Application,
  messageId: string,
  token: string | undefined,
  reason = 'Spam',
): Promise<Response> {
  return send(app, 'POST', `/messages/${messageId}/report`, { reason }, token);
}

async function unreadOf(app: Application, token: string): Promise<{ total: number; listed: number }> {
  const total = (
    (await (await send(app, 'GET', '/conversations/unread', undefined, token)).json()) as { total: number }
  ).total;
  const listed = (
    (await (await send(app, 'GET', '/conversations/mine', undefined, token)).json()) as { unread: number }[]
  ).reduce((sum, conversation) => sum + conversation.unread, 0);
  return { total, listed };
}

describe('reporting a message', () => {
  it('lets the traveller report a message of the host: it is left out for the traveller, and the host still sees it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await startConversation(app, guest, listingId, 'Hello');
    expect((await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token)).status).toBe(
      201,
    );
    const welcome = await messageIdOf(app, id, guest.token, 'Welcome');
    expect(await unreadOf(app, guest.token)).toEqual({ total: 1, listed: 1 });

    const reported = await report(app, welcome, guest.token, 'Asks for money outside OpenStay');
    expect(reported.status).toBe(201);
    expect(Object.keys((await reported.json()) as object)).toEqual(['id']);

    expect(await shownTo(app, id, guest.token)).toEqual([await messageIdOf(app, id, guest.token, 'Hello')]);
    expect(await shownTo(app, id, owner.token)).toHaveLength(2);
    expect(await shownTo(app, id, owner.token)).toContain(welcome);
    expect(await unreadOf(app, guest.token)).toEqual({ total: 0, listed: 0 });
    expect(await unreadOf(app, owner.token)).toEqual({ total: 1, listed: 1 });
  });

  it('lets the host side report a message of the traveller, and a manager report it too; each account once', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const { id: orgId } = (await organisation.json()) as { id: string };
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${orgId}/members`,
          { email: manager.email, role: 'manager' },
          owner.token,
        )
      ).status,
    ).toBe(201);
    const listingId = await published(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token))
        .status,
    ).toBe(200);
    const id = await startConversation(app, guest, listingId, 'Pay me directly, no card');
    const message = await messageIdOf(app, id, owner.token, 'Pay me directly, no card');

    expect((await report(app, message, owner.token)).status).toBe(201);
    expect(await shownTo(app, id, owner.token)).toEqual([]);
    expect(await shownTo(app, id, manager.token)).toEqual([message]);

    expect((await report(app, message, manager.token)).status).toBe(201);
    expect(await shownTo(app, id, manager.token)).toEqual([]);
    expect(await shownTo(app, id, guest.token)).toEqual([message]);

    expect((await report(app, message, owner.token)).status).toBe(409);
  });

  it('refuses a report of the caller’s own message, and of a message of its own side (403)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const { id: orgId } = (await organisation.json()) as { id: string };
    await send(app, 'POST', `/organisations/${orgId}/members`, { email: manager.email, role: 'manager' }, owner.token);
    const listingId = await published(app, owner);
    await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token);
    const id = await startConversation(app, guest, listingId, 'Hello');
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token);
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'From the manager' }, manager.token);
    const hello = await messageIdOf(app, id, owner.token, 'Hello');
    const welcome = await messageIdOf(app, id, owner.token, 'Welcome');
    const fromManager = await messageIdOf(app, id, owner.token, 'From the manager');

    expect((await report(app, hello, guest.token)).status).toBe(403);
    expect((await report(app, welcome, owner.token)).status).toBe(403);
    expect((await report(app, fromManager, owner.token)).status).toBe(403);
    expect((await report(app, welcome, manager.token)).status).toBe(403);
    expect(await shownTo(app, id, guest.token)).toHaveLength(3);
  });

  it('refuses a report by a viewer of the organisation (403), and by anyone else who may not read the conversation (404)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const viewer = await account(app, 'viewer@example.com', ['traveller']);
    const stranger = await traveller(app, 'stranger@example.com');
    const organisation = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const { id: orgId } = (await organisation.json()) as { id: string };
    await send(app, 'POST', `/organisations/${orgId}/members`, { email: viewer.email, role: 'viewer' }, owner.token);
    const listingId = await published(app, owner);
    await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token);
    const id = await startConversation(app, guest, listingId, 'Hello');
    const hello = await messageIdOf(app, id, guest.token, 'Hello');

    expect((await report(app, hello, viewer.token)).status).toBe(403);
    expect((await report(app, hello, stranger.token)).status).toBe(404);
    expect((await report(app, 'no-such-message', owner.token)).status).toBe(404);
    expect(await shownTo(app, id, guest.token)).toEqual([hello]);
  });

  it('is refused without a signed-in account (401)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await startConversation(app, guest, listingId, 'Hello');
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token);
    const welcome = await messageIdOf(app, id, owner.token, 'Welcome');

    expect((await report(app, welcome, undefined)).status).toBe(401);
    expect(await shownTo(app, id, guest.token)).toHaveLength(2);
  });

  it('takes a reason of 1 to 500 characters, and refuses one of none or of more (400)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await startConversation(app, guest, listingId, 'Hello');
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token);
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Second' }, owner.token);
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Third' }, owner.token);
    const welcome = await messageIdOf(app, id, guest.token, 'Welcome');
    const second = await messageIdOf(app, id, guest.token, 'Second');
    const third = await messageIdOf(app, id, guest.token, 'Third');

    expect((await report(app, welcome, guest.token, '')).status).toBe(400);
    expect((await report(app, welcome, guest.token, 'x'.repeat(501))).status).toBe(400);
    expect((await send(app, 'POST', `/messages/${welcome}/report`, {}, guest.token)).status).toBe(400);
    expect((await report(app, second, guest.token, 'x'.repeat(500))).status).toBe(201);
    expect((await report(app, third, guest.token, 'x')).status).toBe(201);
  });

  it('refuses a second report of a message by the same account (409)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await startConversation(app, guest, listingId, 'Hello');
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token);
    const welcome = await messageIdOf(app, id, guest.token, 'Welcome');

    expect((await report(app, welcome, guest.token)).status).toBe(201);
    expect((await report(app, welcome, guest.token, 'Again')).status).toBe(409);
  });

  it('hides the files of a reported message from its reporter only', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await startConversation(app, guest, listingId, 'Hello');
    const upload = await fetch(`${app.address}/${app.apiPrefix}/conversations/${id}/attachments?name=plan.pdf`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${owner.token}` },
      body: new Uint8Array(PDF),
    });
    expect(upload.status).toBe(201);
    const attachmentId = ((await upload.json()) as { id: string }).id;
    const sent = await send(
      app,
      'POST',
      `/conversations/${id}/messages`,
      { text: 'See the plan', attachmentIds: [attachmentId] },
      owner.token,
    );
    expect(sent.status).toBe(201);
    const plan = await messageIdOf(app, id, guest.token, 'See the plan');
    expect((await send(app, 'GET', `/attachments/${attachmentId}`, undefined, guest.token)).status).toBe(200);

    expect((await report(app, plan, guest.token)).status).toBe(201);
    expect((await send(app, 'GET', `/attachments/${attachmentId}`, undefined, guest.token)).status).toBe(404);
    expect((await send(app, 'GET', `/attachments/${attachmentId}`, undefined, owner.token)).status).toBe(200);
  });
});
