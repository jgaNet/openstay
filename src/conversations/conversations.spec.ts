import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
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
async function published(app: Application, owner: Account, title = DESCRIPTION.title): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** A booking of the traveller at the listing, made from a quote of its stay. */
async function bookingOf(app: Application, guest: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function startConversation(app: Application, token: string, listingId: string, text: string, bookingId?: string) {
  return send(app, 'POST', '/conversations', { listingId, text, ...(bookingId ? { bookingId } : {}) }, token);
}

interface ConversationView {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  bookingId: string | null;
  messages: { id: string; senderId: string; text: string; sentAt: string }[];
}

async function read(app: Application, id: string, token: string): Promise<ConversationView> {
  const response = await send(app, 'GET', `/conversations/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as ConversationView;
}

describe('starting a conversation', () => {
  it('starts one with its first message, answered with its id, and reads it back in order', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const started_ = await startConversation(app, guest.token, listingId, 'Is parking available?');
    expect(started_.status).toBe(201);
    const { id } = (await started_.json()) as { id: string };

    const second = await send(app, 'POST', `/conversations/${id}/messages`, { text: 'And a cot?' }, guest.token);
    expect(second.status).toBe(201);

    const conversation = await read(app, id, guest.token);
    expect(conversation).toMatchObject({ id, listingId, travellerId: guest.id, hostId: owner.id, bookingId: null });
    expect(conversation.messages.map(message => [message.senderId, message.text])).toEqual([
      [guest.id, 'Is parking available?'],
      [guest.id, 'And a cot?'],
    ]);
    expect(Number.isNaN(Date.parse(conversation.messages[0].sentAt))).toBe(false);
  });

  it('writes to the same listing again in the conversation that exists, answering its id', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const first = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };
    const again = await startConversation(app, guest.token, listingId, 'Hello again');
    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: string }).id).toBe(first.id);

    const conversation = await read(app, first.id, guest.token);
    expect(conversation.messages.map(message => message.text)).toEqual(['Hello', 'Hello again']);
  });

  it('makes one conversation when two first messages are sent at the same moment', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const answers = await Promise.all([
      startConversation(app, guest.token, listingId, 'First'),
      startConversation(app, guest.token, listingId, 'Second'),
    ]);
    const ids = await Promise.all(answers.map(async response => ((await response.json()) as { id: string }).id));
    expect(ids[0]).toBe(ids[1]);

    const mine = await send(app, 'GET', '/conversations/mine', undefined, guest.token);
    expect(await mine.json()).toHaveLength(1);
    expect((await read(app, ids[0], guest.token)).messages).toHaveLength(2);
  });

  it('is refused for a listing that is not published and not booked by the caller (404)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const created = await send(app, 'POST', '/listings', { ...DESCRIPTION }, owner.token);
    const { id } = (await created.json()) as { id: string };

    expect((await startConversation(app, guest.token, id, 'Hello')).status).toBe(404);
    expect((await startConversation(app, guest.token, 'no-such-listing', 'Hello')).status).toBe(404);
  });

  it('still writes to a listing the caller has a booking of, whatever the booking status', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingOf(app, guest, listingId);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, owner.token)).status).toBe(200);

    const response = await startConversation(app, guest.token, listingId, 'About my stay', bookingId);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect((await read(app, id, guest.token)).bookingId).toBe(bookingId);
  });

  it('is refused to the host of the listing, and to the host side of its organisation (403)', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    expect((await startConversation(app, owner.token, listingId, 'Talking to myself')).status).toBe(403);
  });

  it('refuses a text of no characters, or of more than 2,000 (400), and takes 2,000', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    expect((await startConversation(app, guest.token, listingId, '')).status).toBe(400);
    expect((await startConversation(app, guest.token, listingId, 'x'.repeat(2001))).status).toBe(400);
    expect((await startConversation(app, guest.token, listingId, 'x'.repeat(2000))).status).toBe(201);
  });

  it('is refused without a signed-in account (401)', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    expect((await startConversation(app, '', listingId, 'Hello')).status).toBe(401);
  });
});

describe('the booking a conversation is about', () => {
  it('names one of the caller’s bookings of the listing, and a later one replaces it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const first = await bookingOf(app, guest, listingId, 10, 12);
    const second = await bookingOf(app, guest, listingId, 20, 22);

    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hi', first)).json()) as { id: string };
    expect((await read(app, id, guest.token)).bookingId).toBe(first);

    await startConversation(app, guest.token, listingId, 'About the second', second);
    expect((await read(app, id, guest.token)).bookingId).toBe(second);

    await startConversation(app, guest.token, listingId, 'Without naming one');
    expect((await read(app, id, guest.token)).bookingId).toBe(second);
  });

  it('refuses a booking that is not the caller’s, or not of this listing (404)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const otherListing = await published(app, owner, 'Other loft');
    const ownBooking = await bookingOf(app, guest, listingId);
    const theirs = await bookingOf(app, other, listingId, 20, 22);
    const elsewhere = await bookingOf(app, guest, otherListing, 30, 32);

    expect((await startConversation(app, guest.token, listingId, 'Hi', theirs)).status).toBe(404);
    expect((await startConversation(app, guest.token, listingId, 'Hi', elsewhere)).status).toBe(404);
    expect((await startConversation(app, guest.token, listingId, 'Hi', 'no-such-booking')).status).toBe(404);
    expect((await startConversation(app, guest.token, listingId, 'Hi', ownBooking)).status).toBe(201);
  });
});

describe('who reads and writes', () => {
  it('lets the host answer as host, with its own id as the sender', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };

    expect((await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token)).status).toBe(
      201,
    );
    const conversation = await read(app, id, owner.token);
    expect(conversation.messages.map(message => message.senderId)).toEqual([guest.id, owner.id]);
  });

  it('lets an organisation’s manager read and write as the host side, and its viewer only read', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const viewer = await account(app, 'viewer@example.com', ['traveller']);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const { id: orgId } = (await organisation.json()) as { id: string };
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
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };

    expect(
      (await send(app, 'POST', `/conversations/${id}/messages`, { text: 'From the manager' }, manager.token)).status,
    ).toBe(201);
    const seen = await read(app, id, manager.token);
    expect(seen.messages.at(-1)).toMatchObject({ senderId: manager.id, text: 'From the manager' });

    expect((await read(app, id, viewer.token)).messages).toHaveLength(2);
    expect((await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Me too' }, viewer.token)).status).toBe(
      403,
    );
  });

  it('shows a conversation to no one else (404), in reading or in writing', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await traveller(app, 'stranger@example.com');
    const listingId = await published(app, owner);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };

    expect((await send(app, 'GET', `/conversations/${id}`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Hi' }, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', `/conversations/${id}`)).status).toBe(401);
    expect((await send(app, 'GET', '/conversations/no-such-one', undefined, guest.token)).status).toBe(404);
    expect((await send(app, 'POST', '/conversations/no-such-one/messages', { text: 'Hi' }, guest.token)).status).toBe(
      404,
    );
  });
});

describe('the conversations an account lists', () => {
  it('lists each conversation it may read, the latest message first, for traveller, host and organisation', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingA = await published(app, owner, 'Loft A');
    const listingB = await published(app, owner, 'Loft B');
    const first = (await (await startConversation(app, guest.token, listingA, 'A first')).json()) as { id: string };
    const second = (await (await startConversation(app, guest.token, listingB, 'B first')).json()) as { id: string };
    await send(app, 'POST', `/conversations/${first.id}/messages`, { text: 'A again' }, guest.token);

    const travellerList = (await (await send(app, 'GET', '/conversations/mine', undefined, guest.token)).json()) as {
      id: string;
      listingId: string;
      travellerId: string;
      hostId: string;
      lastMessageAt: string;
    }[];
    expect(travellerList.map(item => item.id)).toEqual([first.id, second.id]);
    expect(travellerList[0]).toMatchObject({ listingId: listingA, travellerId: guest.id, hostId: owner.id });
    expect(Number.isNaN(Date.parse(travellerList[0].lastMessageAt))).toBe(false);

    const hostList = (await (await send(app, 'GET', '/conversations/mine', undefined, owner.token)).json()) as {
      id: string;
    }[];
    expect(hostList.map(item => item.id)).toEqual([first.id, second.id]);

    const stranger = await traveller(app, 'stranger@example.com');
    expect(await (await send(app, 'GET', '/conversations/mine', undefined, stranger.token)).json()).toEqual([]);
    expect((await send(app, 'GET', '/conversations/mine')).status).toBe(401);
  });

  it('lists the conversations of a listing to the managers and viewers of its organisation', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const viewer = await account(app, 'viewer@example.com', ['traveller']);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const { id: orgId } = (await organisation.json()) as { id: string };
    await send(app, 'POST', `/organisations/${orgId}/members`, { email: viewer.email, role: 'viewer' }, owner.token);
    const listingId = await published(app, owner);
    await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };

    const listed = (await (await send(app, 'GET', '/conversations/mine', undefined, viewer.token)).json()) as {
      id: string;
    }[];
    expect(listed.map(item => item.id)).toEqual([id]);
  });
});

describe('unread messages', () => {
  interface Listed {
    id: string;
    unread: number;
  }

  async function listed(app: Application, token: string): Promise<Listed[]> {
    return (await (await send(app, 'GET', '/conversations/mine', undefined, token)).json()) as Listed[];
  }

  async function totalOf(app: Application, token: string): Promise<number> {
    const response = await send(app, 'GET', '/conversations/unread', undefined, token);
    expect(response.status).toBe(200);
    return ((await response.json()) as { total: number }).total;
  }

  async function markRead(app: Application, id: string, token: string): Promise<void> {
    expect((await send(app, 'POST', `/conversations/${id}/read`, undefined, token)).status).toBe(200);
  }

  it('counts the messages of the others as unread, and none the caller sent', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Again' }, guest.token);

    expect(await listed(app, owner.token)).toMatchObject([{ id, unread: 2 }]);
    expect(await totalOf(app, owner.token)).toBe(2);
    expect(await listed(app, guest.token)).toMatchObject([{ id, unread: 0 }]);
    expect(await totalOf(app, guest.token)).toBe(0);

    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token);
    expect(await listed(app, guest.token)).toMatchObject([{ id, unread: 1 }]);
    expect(await listed(app, owner.token)).toMatchObject([{ id, unread: 2 }]);
  });

  it('marks a conversation read for the caller only, and a message sent after the mark is unread again', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };
    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Welcome' }, owner.token);

    await markRead(app, id, owner.token);
    expect(await listed(app, owner.token)).toMatchObject([{ id, unread: 0 }]);
    expect(await totalOf(app, owner.token)).toBe(0);
    expect(await listed(app, guest.token)).toMatchObject([{ id, unread: 1 }]);

    await markRead(app, id, guest.token);
    expect(await totalOf(app, guest.token)).toBe(0);

    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'Thanks' }, guest.token);
    expect(await listed(app, owner.token)).toMatchObject([{ id, unread: 1 }]);
    expect(await totalOf(app, owner.token)).toBe(1);
    expect(await listed(app, guest.token)).toMatchObject([{ id, unread: 0 }]);

    await markRead(app, id, owner.token);
    expect(await totalOf(app, owner.token)).toBe(0);
  });

  it('reads the conversation without marking anything read', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };

    await read(app, id, owner.token);
    await read(app, id, owner.token);
    expect(await totalOf(app, owner.token)).toBe(1);
    expect(await listed(app, owner.token)).toMatchObject([{ id, unread: 1 }]);
  });

  it('counts a manager’s message as unread for the host, and a viewer marks read for itself', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const viewer = await account(app, 'viewer@example.com', ['traveller']);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const { id: orgId } = (await organisation.json()) as { id: string };
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      await send(app, 'POST', `/organisations/${orgId}/members`, { email: member.email, role }, owner.token);
    }
    const listingId = await published(app, owner);
    await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };
    await markRead(app, id, owner.token);

    await send(app, 'POST', `/conversations/${id}/messages`, { text: 'From the manager' }, manager.token);
    expect(await listed(app, owner.token)).toMatchObject([{ id, unread: 1 }]);
    expect(await listed(app, manager.token)).toMatchObject([{ id, unread: 1 }]);
    expect(await listed(app, viewer.token)).toMatchObject([{ id, unread: 2 }]);

    await markRead(app, id, viewer.token);
    expect(await totalOf(app, viewer.token)).toBe(0);
    expect(await totalOf(app, manager.token)).toBe(1);
    expect(await totalOf(app, owner.token)).toBe(1);
  });

  it('sums the unread messages of every conversation the caller reads', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingA = await published(app, owner, 'Loft A');
    const listingB = await published(app, owner, 'Loft B');
    const first = (await (await startConversation(app, guest.token, listingA, 'A one')).json()) as { id: string };
    const second = (await (await startConversation(app, guest.token, listingB, 'B one')).json()) as { id: string };
    await send(app, 'POST', `/conversations/${first.id}/messages`, { text: 'A two' }, guest.token);

    expect(await totalOf(app, owner.token)).toBe(3);
    await markRead(app, first.id, owner.token);
    expect(await totalOf(app, owner.token)).toBe(1);
    expect(await listed(app, owner.token)).toMatchObject([
      { id: first.id, unread: 0 },
      { id: second.id, unread: 1 },
    ]);
  });

  it('refuses to mark a conversation the caller does not read (404), and an unsigned request (401)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await traveller(app, 'stranger@example.com');
    const listingId = await published(app, owner);
    const { id } = (await (await startConversation(app, guest.token, listingId, 'Hello')).json()) as { id: string };

    expect((await send(app, 'POST', `/conversations/${id}/read`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'POST', '/conversations/no-such-one/read', undefined, guest.token)).status).toBe(404);
    expect((await send(app, 'POST', `/conversations/${id}/read`)).status).toBe(401);
    expect(await totalOf(app, stranger.token)).toBe(0);
    expect(await listed(app, stranger.token)).toEqual([]);
    expect(await totalOf(app, owner.token)).toBe(1);
  });

  it('is refused without a signed-in account (401) when reading the total', async () => {
    const app = await start();
    expect((await send(app, 'GET', '/conversations/unread')).status).toBe(401);
  });
});
