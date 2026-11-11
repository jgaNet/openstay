import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const TICKET = { subject: 'Cannot pay for my stay', text: 'The payment page shows an error.' };

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Ticket {
  id: string;
  accountId: string;
  subject: string;
  status: 'open' | 'answered' | 'closed';
  createdAt: string;
  messages: { authorId: string; text: string; at: string }[];
}

interface Summary {
  id: string;
  accountId: string;
  subject: string;
  status: string;
  createdAt: string;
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

/** A server on the database, with administrator `ADMIN`. */
async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl, jobsIntervalSeconds: 60, adminEmails: ADMIN });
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

async function account(app: Application, email: string): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles: ['traveller'] });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

async function openTicket(app: Application, owner: Account, input = TICKET): Promise<string> {
  const response = await send(app, 'POST', '/support/tickets', input, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, id: string, as: Account): Promise<Ticket> {
  const response = await send(app, 'GET', `/support/tickets/${id}`, undefined, as.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Ticket;
}

async function statusOf(app: Application, id: string, as: Account): Promise<string> {
  return (await read(app, id, as)).status;
}

describe('opening a ticket', () => {
  it('creates an open ticket whose text is its first message, and answers its id', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const response = await send(app, 'POST', '/support/tickets', TICKET, guest.token);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    const ticket = await read(app, id, guest);
    expect(ticket).toEqual({
      id,
      accountId: guest.id,
      subject: TICKET.subject,
      status: 'open',
      createdAt: expect.any(String),
      messages: [{ authorId: guest.id, text: TICKET.text, at: expect.any(String) }],
    });
  });

  it('refuses a subject or a text that is empty, only spaces, or too long (400)', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const bad = [
      { subject: '', text: 'x' },
      { subject: '   ', text: 'x' },
      { subject: 'x'.repeat(201), text: 'x' },
      { subject: 'x', text: '' },
      { subject: 'x', text: ' \t ' },
      { subject: 'x', text: 'x'.repeat(2001) },
    ];
    for (const body of bad) {
      expect((await send(app, 'POST', '/support/tickets', body, guest.token)).status).toBe(400);
    }
    expect(await (await send(app, 'GET', '/support/tickets/mine', undefined, guest.token)).json()).toEqual([]);
  });

  it('accepts a subject and a text of exactly the longest length', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const response = await send(
      app,
      'POST',
      '/support/tickets',
      { subject: 'x'.repeat(200), text: 'y'.repeat(2000) },
      guest.token,
    );
    expect(response.status).toBe(201);
  });

  it('refuses a signed-out caller (401)', async () => {
    const app = await start();
    expect((await send(app, 'POST', '/support/tickets', TICKET)).status).toBe(401);
  });
});

describe('messages and status', () => {
  it('keeps messages in the order written, each with its author and time', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const admin = await account(app, ADMIN);
    const id = await openTicket(app, guest);

    expect(
      (await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Any news?' }, admin.token)).status,
    ).toBe(201);
    expect((await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Thanks.' }, guest.token)).status).toBe(
      201,
    );

    const ticket = await read(app, id, guest);
    expect(ticket.messages.map(message => [message.authorId, message.text])).toEqual([
      [guest.id, TICKET.text],
      [admin.id, 'Any news?'],
      [guest.id, 'Thanks.'],
    ]);
  });

  it('answers when an administrator writes, and opens again when its account writes', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const admin = await account(app, ADMIN);
    const id = await openTicket(app, guest);

    await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Looking into it.' }, admin.token);
    expect(await statusOf(app, id, guest)).toBe('answered');

    await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Still broken.' }, guest.token);
    expect(await statusOf(app, id, guest)).toBe('open');
  });

  it('refuses a message that is empty, only spaces, or too long (400), and writes nothing', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const id = await openTicket(app, guest);
    for (const text of ['', '  ', 'x'.repeat(2001)]) {
      expect((await send(app, 'POST', `/support/tickets/${id}/messages`, { text }, guest.token)).status).toBe(400);
    }
    expect((await read(app, id, guest)).messages).toHaveLength(1);
  });

  it('reopens a closed ticket: as open when its account writes, as answered when an administrator does', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const admin = await account(app, ADMIN);

    const first = await openTicket(app, guest);
    await send(app, 'POST', `/support/tickets/${first}/close`, undefined, guest.token);
    await send(app, 'POST', `/support/tickets/${first}/messages`, { text: 'Reopening.' }, guest.token);
    expect(await statusOf(app, first, guest)).toBe('open');

    const second = await openTicket(app, guest);
    await send(app, 'POST', `/support/tickets/${second}/close`, undefined, admin.token);
    await send(app, 'POST', `/support/tickets/${second}/messages`, { text: 'Reopened by us.' }, admin.token);
    expect(await statusOf(app, second, guest)).toBe('answered');
  });

  it('treats an administrator writing on their own ticket as the account writing', async () => {
    const app = await start();
    const admin = await account(app, ADMIN);
    const id = await openTicket(app, admin);
    await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Follow-up.' }, admin.token);
    expect(await statusOf(app, id, admin)).toBe('open');
  });
});

describe('closing a ticket', () => {
  it('closes it when its account closes it, and closing a closed ticket changes nothing', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const id = await openTicket(app, guest);

    expect((await send(app, 'POST', `/support/tickets/${id}/close`, undefined, guest.token)).status).toBe(200);
    expect(await statusOf(app, id, guest)).toBe('closed');

    const before = await read(app, id, guest);
    expect((await send(app, 'POST', `/support/tickets/${id}/close`, undefined, guest.token)).status).toBe(200);
    expect(await read(app, id, guest)).toEqual(before);
  });

  it('closes it when an administrator closes it', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const admin = await account(app, ADMIN);
    const id = await openTicket(app, guest);
    await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Done.' }, admin.token);
    expect((await send(app, 'POST', `/support/tickets/${id}/close`, undefined, admin.token)).status).toBe(200);
    expect(await statusOf(app, id, guest)).toBe('closed');
  });
});

describe('who sees a ticket', () => {
  it('hides a ticket from another account, as if it did not exist (404) for read, write and close', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const other = await account(app, 'other@example.com');
    const id = await openTicket(app, guest);

    expect((await send(app, 'GET', `/support/tickets/${id}`, undefined, other.token)).status).toBe(404);
    expect((await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Hi' }, other.token)).status).toBe(404);
    expect((await send(app, 'POST', `/support/tickets/${id}/close`, undefined, other.token)).status).toBe(404);
    expect(await statusOf(app, id, guest)).toBe('open');
  });

  it('answers a ticket that does not exist with the same 404', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const missing = '00000000-0000-0000-0000-000000000000';
    expect((await send(app, 'GET', `/support/tickets/${missing}`, undefined, guest.token)).status).toBe(404);
    expect((await send(app, 'POST', `/support/tickets/${missing}/close`, undefined, guest.token)).status).toBe(404);
  });

  it('lets an administrator read, write in and close any ticket', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const admin = await account(app, ADMIN);
    const id = await openTicket(app, guest);
    expect((await read(app, id, admin)).subject).toBe(TICKET.subject);
    expect((await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'On it.' }, admin.token)).status).toBe(
      201,
    );
    expect((await send(app, 'POST', `/support/tickets/${id}/close`, undefined, admin.token)).status).toBe(200);
  });

  it('lists to an account only its own tickets, the most recently opened first', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const other = await account(app, 'other@example.com');
    const first = await openTicket(app, guest, { subject: 'First', text: 'a' });
    await openTicket(app, other, { subject: 'Not mine', text: 'b' });
    const second = await openTicket(app, guest, { subject: 'Second', text: 'c' });

    const mine = (await (await send(app, 'GET', '/support/tickets/mine', undefined, guest.token)).json()) as Summary[];
    expect(mine.map(ticket => ticket.id)).toEqual([second, first]);
    expect(mine[0]).toEqual({
      id: second,
      accountId: guest.id,
      subject: 'Second',
      status: 'open',
      createdAt: expect.any(String),
    });
  });

  it('answers 401 to the reads of a signed-out caller', async () => {
    const app = await start();
    expect((await send(app, 'GET', '/support/tickets/mine')).status).toBe(401);
    expect((await send(app, 'GET', '/support/tickets/00000000-0000-0000-0000-000000000000')).status).toBe(401);
  });
});

describe('the administrators’ list', () => {
  it('lists every ticket the oldest first, and only those of one status when asked', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const other = await account(app, 'other@example.com');
    const admin = await account(app, ADMIN);
    const first = await openTicket(app, guest, { subject: 'First', text: 'a' });
    const second = await openTicket(app, other, { subject: 'Second', text: 'b' });
    const third = await openTicket(app, guest, { subject: 'Third', text: 'c' });
    await send(app, 'POST', `/support/tickets/${second}/messages`, { text: 'Answer.' }, admin.token);
    await send(app, 'POST', `/support/tickets/${third}/close`, undefined, guest.token);

    const all = (await (await send(app, 'GET', '/admin/support/tickets', undefined, admin.token)).json()) as Summary[];
    expect(all.map(ticket => [ticket.id, ticket.status])).toEqual([
      [first, 'open'],
      [second, 'answered'],
      [third, 'closed'],
    ]);

    const answered = (await (
      await send(app, 'GET', '/admin/support/tickets?status=answered', undefined, admin.token)
    ).json()) as Summary[];
    expect(answered.map(ticket => ticket.id)).toEqual([second]);

    const open = (await (
      await send(app, 'GET', '/admin/support/tickets?status=open', undefined, admin.token)
    ).json()) as Summary[];
    expect(open.map(ticket => ticket.id)).toEqual([first]);
  });

  it('refuses a status that is not one of the three (400)', async () => {
    const app = await start();
    const admin = await account(app, ADMIN);
    for (const status of ['', 'pending', 'Open']) {
      expect((await send(app, 'GET', `/admin/support/tickets?status=${status}`, undefined, admin.token)).status).toBe(
        400,
      );
    }
  });

  it('refuses anyone else (403), with or without a status', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    expect((await send(app, 'GET', '/admin/support/tickets', undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/support/tickets?status=bogus', undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/support/tickets')).status).toBe(401);
  });
});

describe('the audit log', () => {
  it('has no entry for answering or closing a ticket', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com');
    const admin = await account(app, ADMIN);
    const id = await openTicket(app, guest);
    await send(app, 'POST', `/support/tickets/${id}/messages`, { text: 'Answer.' }, admin.token);
    await send(app, 'POST', `/support/tickets/${id}/close`, undefined, admin.token);

    const entries = await send(app, 'GET', `/admin/audit?subjectId=${id}`, undefined, admin.token);
    expect(entries.status).toBe(200);
    expect(await entries.json()).toEqual([]);
  });
});
