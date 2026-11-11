import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';
import { Service, serviceAnswering } from '../testing/notification-service';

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

interface Account {
  id: string;
  email: string;
  token: string;
}

let databaseUrl: string;
const started: Application[] = [];
const services: Service[] = [];
const savedWindow = process.env.MESSAGE_NOTICE_WINDOW_SECONDS;

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const service of services.splice(0)) {
    await service.close();
  }
  if (savedWindow === undefined) {
    delete process.env.MESSAGE_NOTICE_WINDOW_SECONDS;
  } else {
    process.env.MESSAGE_NOTICE_WINDOW_SECONDS = savedWindow;
  }
});

interface StartOptions {
  notifyUrl?: string;
  messageNoticeWindowSeconds?: number;
}

/** An application on the test database. Each one given the same database shares its state with the others. */
async function start({ notifyUrl, messageNoticeWindowSeconds = 900 }: StartOptions = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, notifyUrl, messageNoticeWindowSeconds });
  await app.start(0);
  started.push(app);
  return app;
}

async function serviceFor(answer: (received: number) => 'accept' | 'refuse' | 'silent'): Promise<Service> {
  const service = await serviceAnswering(answer);
  services.push(service);
  return service;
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

/** A published listing of the host, with its house rules set, so that travellers may write to it. */
async function published(app: Application, owner: Account, title = DESCRIPTION.title): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Starts a conversation of the traveller about the listing, and answers its id. */
async function startConversation(app: Application, guest: Account, listingId: string, text = 'Hello'): Promise<string> {
  const response = await send(app, 'POST', '/conversations', { listingId, text }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Writes a message in the conversation, as `writer`, and expects it to be written. */
async function write(app: Application, writer: Account, conversationId: string, text = 'Another one') {
  const response = await send(app, 'POST', `/conversations/${conversationId}/messages`, { text }, writer.token);
  expect(response.status).toBe(201);
}

/** The message notice rows in the database, read directly. */
async function noticeRows(): Promise<
  { id: string; conversation_id: string; account_id: string; accepted_at: string | null }[]
> {
  const database = await openFixture(databaseUrl);
  return (await database
    .prepare('SELECT id, conversation_id, account_id, accepted_at FROM message_notices ORDER BY created_at, id')
    .all()) as unknown as { id: string; conversation_id: string; account_id: string; accepted_at: string | null }[];
}

/** Waits until `condition` holds, polling, or fails after `timeoutMs`. */
async function until(condition: () => boolean | Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) {
      throw new Error('the condition did not come true in time');
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('the notice of a new message', () => {
  it('tells the host when the traveller writes: its own id, the kind, the account and the conversation; the traveller is not told', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const owner = await host(app);
    const guest = await traveller(app);
    const conversationId = await startConversation(app, guest, await published(app, owner));

    await until(() => service.arrivals.length === 1);
    const [{ body }] = service.arrivals;
    expect(Object.keys(body).sort()).toEqual(['accountId', 'conversationId', 'id', 'kind', 'lang']);
    expect(body).toEqual({ id: expect.any(String), kind: 'message', accountId: owner.id, conversationId, lang: 'en' });
    await until(async () => (await noticeRows()).every(row => row.accepted_at !== null));
    await pause(200);
    expect(service.arrivals).toHaveLength(1);
    expect(await noticeRows()).toEqual([
      { id: body.id, conversation_id: conversationId, account_id: owner.id, accepted_at: expect.any(String) },
    ]);
  });

  it('tells the traveller when the host side writes, and never the manager or the viewer of the organisation', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const owner = await host(app);
    const guest = await traveller(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const viewer = await account(app, 'viewer@example.com', ['traveller']);
    const { id: orgId } = (await (
      await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token)
    ).json()) as { id: string };
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      expect(
        (await send(app, 'POST', `/organisations/${orgId}/members`, { email: member.email, role }, owner.token)).status,
      ).toBe(201);
    }
    const listingId = await published(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token))
        .status,
    ).toBe(200);
    const conversationId = await startConversation(app, guest, listingId);
    await until(() => service.arrivals.length === 1);

    await write(app, manager, conversationId, 'From the manager');
    await until(() => service.arrivals.length === 2);
    expect(service.arrivals[1].body).toEqual({
      id: expect.any(String),
      kind: 'message',
      accountId: guest.id,
      conversationId,
      lang: 'en',
    });

    expect(
      (await send(app, 'POST', `/conversations/${conversationId}/messages`, { text: 'Me too' }, viewer.token)).status,
    ).toBe(403);
    await pause(200);
    expect(service.arrivals.map(arrival => arrival.body.accountId).sort()).toEqual([owner.id, guest.id].sort());
  });

  it('sends no further notice to an account for a conversation within the window, and one for the first message after it', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url, messageNoticeWindowSeconds: 2 });
    const owner = await host(app);
    const guest = await traveller(app);
    const conversationId = await startConversation(app, guest, await published(app, owner));
    await until(() => service.arrivals.length === 1);

    await write(app, guest, conversationId, 'Second');
    await write(app, guest, conversationId, 'Third');
    await pause(300);
    expect(service.arrivals).toHaveLength(1);
    expect(await noticeRows()).toHaveLength(1);

    await pause(2000);
    await write(app, guest, conversationId, 'Fourth, after the window');
    await until(() => service.arrivals.length === 2);
    expect(service.arrivals.map(arrival => arrival.body.accountId)).toEqual([owner.id, owner.id]);
    expect(service.arrivals[1].body.id).not.toBe(service.arrivals[0].body.id);
    await until(async () => (await noticeRows()).length === 2);
  }, 15_000);

  it('counts each account and each conversation on its own: two conversations send the host one notice each', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const owner = await host(app);
    const listingId = await published(app, owner);
    const first = await traveller(app, 'first@example.com');
    const second = await traveller(app, 'second@example.com');
    const firstConversation = await startConversation(app, first, listingId);
    const secondConversation = await startConversation(app, second, listingId);

    await until(() => service.arrivals.length === 2);
    expect(service.arrivals.map(arrival => arrival.body.conversationId).sort()).toEqual(
      [firstConversation, secondConversation].sort(),
    );
    expect(service.arrivals.every(arrival => arrival.body.accountId === owner.id)).toBe(true);
  });

  it('tells each side of one conversation of the messages it did not write: the host, then the traveller', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const owner = await host(app);
    const guest = await traveller(app);
    const conversationId = await startConversation(app, guest, await published(app, owner));
    await until(() => service.arrivals.length === 1);

    await write(app, owner, conversationId, 'Reply from the host');
    await until(() => service.arrivals.length === 2);
    expect(service.arrivals.map(arrival => arrival.body.accountId)).toEqual([owner.id, guest.id]);
  });

  it('sends one notice when two messages are written at the same moment on two servers sharing the database', async () => {
    const service = await serviceFor(() => 'accept');
    const first = await start({ notifyUrl: service.url, messageNoticeWindowSeconds: 1 });
    const second = await start({ notifyUrl: service.url, messageNoticeWindowSeconds: 1 });
    const owner = await host(first);
    const guest = await traveller(first);
    const conversationId = await startConversation(first, guest, await published(first, owner));
    await until(() => service.arrivals.length === 1);
    await pause(1100);

    const writes = await Promise.all([
      send(first, 'POST', `/conversations/${conversationId}/messages`, { text: 'At once, one' }, guest.token),
      send(second, 'POST', `/conversations/${conversationId}/messages`, { text: 'At once, two' }, guest.token),
    ]);
    expect(writes.map(response => response.status)).toEqual([201, 201]);

    await until(() => service.arrivals.length >= 2);
    await pause(300);
    expect(service.arrivals).toHaveLength(2);
    expect(service.arrivals[1].body.accountId).toBe(owner.id);
    expect(await noticeRows()).toHaveLength(2);
  });

  it('sends no notice for a message that is refused, and writes none: the window then counts the messages written', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url, messageNoticeWindowSeconds: 0 });
    const owner = await host(app);
    const guest = await traveller(app);
    const conversationId = await startConversation(app, guest, await published(app, owner));
    await until(() => service.arrivals.length === 1);

    const refused = await send(
      app,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'With a file', attachmentIds: ['no-such-file'] },
      guest.token,
    );
    expect(refused.status).toBe(404);
    await pause(200);
    expect(service.arrivals).toHaveLength(1);
    expect(await noticeRows()).toHaveLength(1);

    await write(app, guest, conversationId);
    await until(() => service.arrivals.length === 2);
    expect(await noticeRows()).toHaveLength(2);
  });

  it('is sent again, with the same id and body, until the service accepts it; the message is then sent no more', async () => {
    const service = await serviceFor(received => (received < 2 ? 'refuse' : 'accept'));
    const app = await start({ notifyUrl: service.url });
    const owner = await host(app);
    const guest = await traveller(app);
    await startConversation(app, guest, await published(app, owner));

    await until(() => service.arrivals.length === 3);
    await until(async () => (await noticeRows()).every(row => row.accepted_at !== null));
    const [first, second, third] = service.arrivals;
    expect(second.body).toEqual(first.body);
    expect(third.body).toEqual(first.body);
    expect(third.at - second.at).toBeLessThanOrEqual(5500);
    await pause(1500);
    expect(service.arrivals).toHaveLength(3);
  });

  it('is sent by the server started again after a server stopped with it pending, with the same id', async () => {
    let refusing = true;
    const service = await serviceFor(() => (refusing ? 'refuse' : 'accept'));
    const first = await start({ notifyUrl: service.url });
    const owner = await host(first);
    const guest = await traveller(first);
    const conversationId = await startConversation(first, guest, await published(first, owner));
    await until(() => service.arrivals.length >= 1);

    await first.stop();
    started.splice(started.indexOf(first), 1);
    const seenBeforeRestart = service.arrivals.length;
    await pause(1200);
    expect(service.arrivals).toHaveLength(seenBeforeRestart);

    refusing = false;
    await start({ notifyUrl: service.url });
    await until(() => service.arrivals.some(arrival => arrival.answered === 'accepted'));
    await until(async () => (await noticeRows()).every(row => row.accepted_at !== null));
    expect(new Set(service.arrivals.map(arrival => arrival.body.id)).size).toBe(1);
    expect(service.arrivals.every(arrival => arrival.body.conversationId === conversationId)).toBe(true);
    expect(await noticeRows()).toHaveLength(1);
  });

  it('is not sent, nor kept, without NOTIFY_URL: the message is written and no notice is recorded', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    await startConversation(app, guest, await published(app, owner));
    await pause(100);
    expect(await noticeRows()).toEqual([]);
  });

  it('takes the window from MESSAGE_NOTICE_WINDOW_SECONDS when it is set', async () => {
    const service = await serviceFor(() => 'accept');
    process.env.MESSAGE_NOTICE_WINDOW_SECONDS = '0';
    const app = await createApplication({ databaseUrl, notifyUrl: service.url });
    await app.start(0);
    started.push(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const conversationId = await startConversation(app, guest, await published(app, owner));
    await write(app, guest, conversationId);

    await until(() => service.arrivals.length === 2);
  });

  it('is 900 seconds when MESSAGE_NOTICE_WINDOW_SECONDS is not set', async () => {
    const service = await serviceFor(() => 'accept');
    delete process.env.MESSAGE_NOTICE_WINDOW_SECONDS;
    const app = await createApplication({ databaseUrl, notifyUrl: service.url });
    await app.start(0);
    started.push(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const conversationId = await startConversation(app, guest, await published(app, owner));
    await write(app, guest, conversationId);

    await until(() => service.arrivals.length === 1);
    await pause(200);
    expect(service.arrivals).toHaveLength(1);
  });

  it.each([-1, 1.5, Number.NaN])(
    'refuses a window of %p when the application starts: a whole number of seconds, at least 0',
    async seconds => {
      await expect(createApplication({ databaseUrl, messageNoticeWindowSeconds: seconds })).rejects.toThrow(
        'MESSAGE_NOTICE_WINDOW_SECONDS is a whole number of seconds, at least 0',
      );
    },
  );
});
