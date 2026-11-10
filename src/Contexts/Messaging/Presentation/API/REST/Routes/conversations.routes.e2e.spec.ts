import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A traveller writes to the host of a listing, and only the people concerned read it: one conversation per traveller and listing,
 * about one of the traveller's bookings or none, read by the traveller, the host, and the managers and viewers of the organisation.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: { type: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function listing(token: string, publish = true): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  if (publish) await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  return (await command('POST', '/bookings', { quoteId }, token)).result!.id;
}

const write = (token: string, listingId: string, text: string, bookingId?: string) =>
  command('POST', '/conversations', { listingId, text, ...(bookingId ? { bookingId } : {}) }, token);

type Conversation = {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  bookingId: string | null;
  messages: { id: string; senderId: string; text: string; sentAt: string; masked: boolean }[];
};

const read = async (id: string, token?: string) => {
  const response = await request('GET', `/conversations/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Conversation };
};

const mine = async (token: string) =>
  (await (await request('GET', '/conversations/mine', undefined, token)).json()) as {
    id: string;
    listingId: string;
    travellerId: string;
    hostId: string;
    lastMessageAt: string;
  }[];

describe('Writing to a host', () => {
  it('starts one conversation per traveller and listing, and a later message goes into it, in order', async () => {
    const host = await account('conv-host-1@example.com', ['host']);
    const traveller = await account('conv-traveller-1@example.com', ['traveller']);
    const id = await listing(host.token);

    const first = await write(traveller.token, id, 'Is the place quiet?');
    expect(first.status).toBe('SUCCESS');
    const again = await write(traveller.token, id, 'And is there a lift?');
    expect(again.result!.id).toBe(first.result!.id);
    expect(
      (await command('POST', `/conversations/${first.result!.id}/messages`, { text: 'Yes, to both.' }, host.token))
        .status,
    ).toBe('SUCCESS');

    for (const token of [traveller.token, host.token]) {
      const { status, body } = await read(first.result!.id, token);
      expect(status).toBe(200);
      expect(body).toMatchObject({
        id: first.result!.id,
        listingId: id,
        travellerId: traveller.id,
        hostId: host.id,
        bookingId: null,
      });
      expect(body.messages.map(m => [m.senderId, m.text])).toEqual([
        [traveller.id, 'Is the place quiet?'],
        [traveller.id, 'And is there a lift?'],
        [host.id, 'Yes, to both.'],
      ]);
      expect(new Date(body.messages[0].sentAt).toISOString()).toBe(body.messages[0].sentAt);
    }
  });

  it('makes one conversation of two first messages sent at the same moment', async () => {
    const host = await account('conv-host-2@example.com', ['host']);
    const traveller = await account('conv-traveller-2@example.com', ['traveller']);
    const id = await listing(host.token);

    const both = await Promise.all([write(traveller.token, id, 'One'), write(traveller.token, id, 'Two')]);
    expect(both.map(each => each.status)).toEqual(['SUCCESS', 'SUCCESS']);
    expect(both[0].result!.id).toBe(both[1].result!.id);
    expect((await read(both[0].result!.id, host.token)).body.messages.map(m => m.text).sort()).toEqual(['One', 'Two']);
    expect(await mine(traveller.token)).toHaveLength(1);
  });

  it('is refused for the listing’s own host, for a text out of 1 to 2,000 characters and for a listing that is not published', async () => {
    const host = await account('conv-host-3@example.com', ['host']);
    const traveller = await account('conv-traveller-3@example.com', ['traveller']);
    const id = await listing(host.token);
    const draft = await listing(host.token, false);

    expect((await write(host.token, id, 'Hello me')).error?.type).toBe('CannotWriteToYourOwnListing');
    expect((await write(traveller.token, id, '')).error?.type).toBe('InvalidMessageText');
    expect((await write(traveller.token, id, 'x'.repeat(2001))).error?.type).toBe('InvalidMessageText');
    expect((await write(traveller.token, id, 'x'.repeat(2000))).status).toBe('SUCCESS');
    expect((await write(traveller.token, draft, 'Hello')).status).toBe('ERROR');
    expect((await write(traveller.token, 'no-such-listing', 'Hello')).status).toBe('ERROR');
    expect((await request('POST', '/conversations', { listingId: id, text: 'Hi' })).status).toBe(401);
  });

  it('is about a booking of the traveller of that listing, replaced by naming another, and refuses any other', async () => {
    const host = await account('conv-host-4@example.com', ['host']);
    const traveller = await account('conv-traveller-4@example.com', ['traveller']);
    const other = await account('conv-other-4@example.com', ['traveller']);
    const id = await listing(host.token);
    const otherListing = await listing(host.token);
    const first = await book(traveller.token, id, '2027-05-02', '2027-05-04');
    const second = await book(traveller.token, id, '2027-06-02', '2027-06-04');
    const notOfTheListing = await book(traveller.token, otherListing, '2027-05-02', '2027-05-04');
    const notTheirs = await book(other.token, id, '2027-07-02', '2027-07-04');

    expect((await write(traveller.token, id, 'About a stay', notTheirs)).error?.type).toBe('NotYourBooking');
    expect((await write(traveller.token, id, 'About a stay', notOfTheListing)).error?.type).toBe('NotYourBooking');
    const started = await write(traveller.token, id, 'About a stay', first);
    expect((await read(started.result!.id, traveller.token)).body.bookingId).toBe(first);

    await write(traveller.token, id, 'No, the other one', second);
    expect((await read(started.result!.id, host.token)).body.bookingId).toBe(second);
    await write(traveller.token, id, 'Still the same');
    expect((await read(started.result!.id, host.token)).body.bookingId).toBe(second);
    expect((await write(traveller.token, id, 'Hello', notTheirs)).error?.type).toBe('NotYourBooking');
  });

  it('lets a traveller write to the host of a listing no longer published when they have a booking of it', async () => {
    const host = await account('conv-host-5@example.com', ['host']);
    const traveller = await account('conv-traveller-5@example.com', ['traveller']);
    const id = await listing(host.token);
    const booking = await book(traveller.token, id, '2027-05-02', '2027-05-04');
    await command('POST', `/listings/${id}/archive`, undefined, host.token);

    expect((await write(traveller.token, id, 'About my stay', booking)).status).toBe('SUCCESS');
  });
});

describe('Who reads and who writes', () => {
  it('is the traveller and the host; to anyone else the conversation does not exist', async () => {
    const host = await account('conv-host-6@example.com', ['host']);
    const traveller = await account('conv-traveller-6@example.com', ['traveller']);
    const stranger = await account('conv-stranger-6@example.com', ['traveller']);
    const id = await listing(host.token);
    const conversationId = (await write(traveller.token, id, 'Hello')).result!.id;

    expect((await read(conversationId, stranger.token)).status).toBe(404);
    expect((await read('no-such-conversation', traveller.token)).status).toBe(404);
    expect((await read(conversationId)).status).toBe(401);
    expect(
      (await command('POST', `/conversations/${conversationId}/messages`, { text: 'Hi' }, stranger.token)).status,
    ).toBe('ERROR');
    expect(await mine(stranger.token)).toEqual([]);
    expect((await read(conversationId, traveller.token)).body.messages).toHaveLength(1);
  });

  it('is, for an organisation’s listing, its managers who write with their own id, and its viewers who only read', async () => {
    const owner = await account('conv-owner-7@example.com', ['host']);
    const manager = await account('conv-manager-7@example.com', ['traveller']);
    const viewer = await account('conv-viewer-7@example.com', ['traveller']);
    const traveller = await account('conv-traveller-7@example.com', ['traveller']);
    const organisationId = (await command('POST', '/organisations', { name: 'Casa Azul' }, owner.token)).result!.id;
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'conv-manager-7@example.com', role: 'manager' },
      owner.token,
    );
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'conv-viewer-7@example.com', role: 'viewer' },
      owner.token,
    );
    const id = await listing(owner.token);
    await command('POST', `/listings/${id}/move-to-organisation`, { organisationId }, owner.token);

    const conversationId = (await write(traveller.token, id, 'Hello')).result!.id;
    expect(
      (await command('POST', `/conversations/${conversationId}/messages`, { text: 'From the manager' }, manager.token))
        .status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/conversations/${conversationId}/messages`, { text: 'From the viewer' }, viewer.token))
        .error?.type,
    ).toBe('ViewersDoNotWrite');

    const asViewer = await read(conversationId, viewer.token);
    expect(asViewer.status).toBe(200);
    expect(asViewer.body.hostId).toBe(owner.id);
    expect(asViewer.body.messages.map(m => [m.senderId, m.text])).toEqual([
      [traveller.id, 'Hello'],
      [manager.id, 'From the manager'],
    ]);
    expect((await read(conversationId, manager.token)).status).toBe(200);
    expect((await mine(manager.token)).map(each => each.id)).toEqual([conversationId]);
    expect((await mine(viewer.token)).map(each => each.id)).toEqual([conversationId]);
    expect((await mine(owner.token)).map(each => each.id)).toEqual([conversationId]);
  });
});

describe('Each person’s list', () => {
  it('has every conversation the account may read, the latest message first', async () => {
    const host = await account('conv-host-8@example.com', ['host']);
    const traveller = await account('conv-traveller-8@example.com', ['traveller']);
    const one = await listing(host.token);
    const two = await listing(host.token);

    const a = (await write(traveller.token, one, 'First listing')).result!.id;
    const b = (await write(traveller.token, two, 'Second listing')).result!.id;
    expect((await mine(traveller.token)).map(each => each.id)).toEqual([b, a]);

    await new Promise(resolve => setTimeout(resolve, 5));
    await command('POST', `/conversations/${a}/messages`, { text: 'The host answers' }, host.token);
    const list = await mine(host.token);
    expect(list.map(each => each.id)).toEqual([a, b]);
    expect(list[0]).toMatchObject({ listingId: one, travellerId: traveller.id, hostId: host.id });
    expect(list[0].lastMessageAt >= list[1].lastMessageAt).toBe(true);
    expect((await request('GET', '/conversations/mine')).status).toBe(401);
  });
});

describe('The relationships Messaging has with the contexts it asks', () => {
  it('Listings → Messaging: a conversation is found by the id Listings answered for the listing, with its host', async () => {
    const host = await account('conv-host-9@example.com', ['host']);
    const traveller = await account('conv-traveller-9@example.com', ['traveller']);
    const listingId = await listing(host.token);

    const conversationId = (await write(traveller.token, listingId, 'Hello')).result!.id;
    const found = await read(conversationId, traveller.token);
    expect(found.body.id).toBe(conversationId);
    expect(found.body.listingId).toBe(listingId);
    expect(found.body.hostId).toBe(host.id);
  });

  it('Booking → Messaging: a conversation is about the booking Booking answered for the traveller', async () => {
    const host = await account('conv-host-10@example.com', ['host']);
    const traveller = await account('conv-traveller-10@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const bookingId = await book(traveller.token, listingId, '2027-08-02', '2027-08-04');

    const conversationId = (await write(traveller.token, listingId, 'About my stay', bookingId)).result!.id;
    expect((await read(conversationId, host.token)).body.bookingId).toBe(bookingId);
  });

  it('Accounts → Messaging: the owner and the members Accounts answered for the organisation read the conversation of its listing', async () => {
    const owner = await account('conv-owner-11@example.com', ['host']);
    const manager = await account('conv-manager-11@example.com', ['traveller']);
    const traveller = await account('conv-traveller-11@example.com', ['traveller']);
    const organisationId = (await command('POST', '/organisations', { name: 'Casa Verde' }, owner.token)).result!.id;
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'conv-manager-11@example.com', role: 'manager' },
      owner.token,
    );
    const listingId = await listing(owner.token);
    await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);

    const conversationId = (await write(traveller.token, listingId, 'Hello')).result!.id;
    expect((await read(conversationId, manager.token)).body.id).toBe(conversationId);
    expect((await read(conversationId, owner.token)).body.id).toBe(conversationId);
  });
});

describe('Unread messages', () => {
  const unreadOf = async (token: string, id: string) =>
    (
      (await (await request('GET', '/conversations/mine', undefined, token)).json()) as { id: string; unread: number }[]
    ).find(each => each.id === id)?.unread;
  const total = async (token: string) =>
    (await (await request('GET', '/conversations/unread', undefined, token)).json()) as { total: number };
  const markRead = (id: string, token: string) => command('POST', `/conversations/${id}/read`, undefined, token);

  it('counts, for each person, the messages of a conversation they have not read, and never their own', async () => {
    const host = await account('conv-host-12@example.com', ['host']);
    const traveller = await account('conv-traveller-12@example.com', ['traveller']);
    const id = await listing(host.token);
    const conversationId = (await write(traveller.token, id, 'Hello')).result!.id;

    expect(await unreadOf(traveller.token, conversationId)).toBe(0);
    expect(await unreadOf(host.token, conversationId)).toBe(1);
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Hi back' }, host.token);
    expect(await unreadOf(host.token, conversationId)).toBe(1);
    expect(await unreadOf(traveller.token, conversationId)).toBe(1);
    expect(await total(host.token)).toEqual({ total: 1 });
    expect(await total(traveller.token)).toEqual({ total: 1 });
  });

  it('is marked read for the person who marks it, and reading the conversation marks nothing', async () => {
    const host = await account('conv-host-14@example.com', ['host']);
    const traveller = await account('conv-traveller-14@example.com', ['traveller']);
    const id = await listing(host.token);
    const conversationId = (await write(traveller.token, id, 'Hello')).result!.id;
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Hi back' }, host.token);

    expect((await markRead(conversationId, host.token)).status).toBe('SUCCESS');
    expect(await unreadOf(host.token, conversationId)).toBe(0);
    expect(await unreadOf(traveller.token, conversationId)).toBe(1);
    expect((await read(conversationId, traveller.token)).status).toBe(200);
    expect(await unreadOf(traveller.token, conversationId)).toBe(1);

    await write(traveller.token, id, 'Again');
    expect(await unreadOf(host.token, conversationId)).toBe(1);
    expect(await total(host.token)).toEqual({ total: 1 });
  });

  it('is marked read by a viewer of the organisation, and refused to a stranger', async () => {
    const owner = await account('conv-owner-15@example.com', ['host']);
    const viewer = await account('conv-viewer-15@example.com', ['traveller']);
    const stranger = await account('conv-stranger-15@example.com', ['traveller']);
    const traveller = await account('conv-traveller-15@example.com', ['traveller']);
    const organisationId = (await command('POST', '/organisations', { name: 'Casa Rosa' }, owner.token)).result!.id;
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'conv-viewer-15@example.com', role: 'viewer' },
      owner.token,
    );
    const id = await listing(owner.token);
    await command('POST', `/listings/${id}/move-to-organisation`, { organisationId }, owner.token);
    const conversationId = (await write(traveller.token, id, 'Hello')).result!.id;

    expect(await unreadOf(viewer.token, conversationId)).toBe(1);
    expect((await markRead(conversationId, viewer.token)).status).toBe('SUCCESS');
    expect(await unreadOf(viewer.token, conversationId)).toBe(0);
    expect((await markRead(conversationId, stranger.token)).status).toBe('ERROR');
    expect(await total(stranger.token)).toEqual({ total: 0 });
    expect((await request('GET', '/conversations/unread')).status).toBe(401);
  });
});

describe('Contact details held back', () => {
  it('hides them from the reader but the sender until a stay is paid, then shows everything in full', async () => {
    const host = await account('conv-host-53@example.com', ['host']);
    const traveller = await account('conv-traveller-53@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const conversationId = (await write(traveller.token, listingId, 'Hello')).result!.id;
    await command(
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'Mail me: anna.b@mail.example.com' },
      host.token,
    );

    const hidden = await read(conversationId, traveller.token);
    expect(hidden.body.messages.map(each => [each.text, each.masked])).toEqual([
      ['Hello', false],
      ['Mail me: [hidden]', true],
    ]);
    const own = await read(conversationId, host.token);
    expect(own.body.messages[1]).toMatchObject({ text: 'Mail me: anna.b@mail.example.com', masked: false });

    const bookingId = await book(traveller.token, listingId, '2027-09-02', '2027-09-04');
    expect((await read(conversationId, traveller.token)).body.messages[1].masked).toBe(true);
    await command('POST', `/bookings/${bookingId}/accept`, undefined, host.token);
    await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token);

    const shown = await read(conversationId, traveller.token);
    expect(shown.body.messages[1]).toMatchObject({ text: 'Mail me: anna.b@mail.example.com', masked: false });
  });
});
