import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * Support tickets (request 74): an account opens a ticket, the account and the administrators write in it, and either closes it. Its
 * status follows who wrote last; a ticket is read by its account and the administrators, and to anyone else it does not exist.
 */
const ADMIN = 'tickets-admin@example.com';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  app = await createApplication({
    databaseUrl,
    clockOffsetDays: 0,
    adminEmails: ADMIN,
    paymentTtlSeconds: YEAR_SECONDS,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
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

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** A command answered as request 1 says: 200 with its result when it succeeded, or a refusal named by its rule. */
async function act(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const response = await request(method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200) return { status: 'SUCCESS', result: payload as { id: string } };
  return { status: 'ERROR', error: payload.error as string };
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

type Message = { authorId: string; text: string; at: string };
type Ticket = {
  id: string;
  accountId: string;
  subject: string;
  status: string;
  createdAt: string;
  messages: Message[];
};
type Summary = { id: string; accountId: string; subject: string; status: string; createdAt: string };

async function read(id: string, token: string): Promise<Ticket> {
  return (await (await request('GET', `/support/tickets/${id}`, undefined, token)).json()) as Ticket;
}

it('an account opens a ticket, the administrator answers it, the account writes back and either closes it', async () => {
  const owner = await account('tickets-owner-1@example.com', ['traveller']);
  const admin = await account(ADMIN, ['traveller']);

  const opened = await act(
    'POST',
    '/support/tickets',
    { subject: 'Lost keys', text: 'I cannot find the keys' },
    owner.token,
  );
  expect(opened.status).toBe('SUCCESS');
  const id = opened.result!.id;

  let ticket = await read(id, owner.token);
  expect(ticket).toMatchObject({ id, accountId: owner.id, subject: 'Lost keys', status: 'open' });
  expect(ticket.messages.map(each => [each.authorId, each.text])).toEqual([[owner.id, 'I cannot find the keys']]);

  expect((await act('POST', `/support/tickets/${id}/messages`, { text: 'Any news?' }, admin.token)).status).toBe(
    'SUCCESS',
  );
  expect((await read(id, owner.token)).status).toBe('answered');

  await act('POST', `/support/tickets/${id}/messages`, { text: 'Still looking' }, owner.token);
  ticket = await read(id, owner.token);
  expect(ticket.status).toBe('open');
  expect(ticket.messages.map(each => each.authorId)).toEqual([owner.id, admin.id, owner.id]);

  expect((await act('POST', `/support/tickets/${id}/close`, undefined, owner.token)).status).toBe('SUCCESS');
  expect((await read(id, owner.token)).status).toBe('closed');
  // Closing a closed ticket changes nothing.
  expect((await act('POST', `/support/tickets/${id}/close`, undefined, admin.token)).status).toBe('SUCCESS');
  expect((await read(id, owner.token)).status).toBe('closed');

  // A message on a closed ticket reopens it: the account's makes it open, an administrator's answered.
  await act('POST', `/support/tickets/${id}/messages`, { text: 'Found them' }, owner.token);
  expect((await read(id, owner.token)).status).toBe('open');
  await act('POST', `/support/tickets/${id}/close`, undefined, owner.token);
  await act('POST', `/support/tickets/${id}/messages`, { text: 'Glad to hear it' }, admin.token);
  expect((await read(id, owner.token)).status).toBe('answered');
});

it('the ticket is read by its account and the administrators; to anyone else it does not exist', async () => {
  const owner = await account('tickets-owner-2@example.com', ['traveller']);
  const stranger = await account('tickets-stranger-2@example.com', ['traveller']);
  const admin = await account(ADMIN, ['traveller']);
  const { result } = await act('POST', '/support/tickets', { subject: 'Billing', text: 'Charged twice' }, owner.token);
  const id = result!.id;

  expect((await request('GET', `/support/tickets/${id}`, undefined, stranger.token)).status).toBe(404);
  expect((await request('GET', `/support/tickets/${id}`)).status).toBe(401);
  expect((await act('POST', `/support/tickets/${id}/messages`, { text: 'Me too' }, stranger.token)).status).toBe(
    'ERROR',
  );
  expect((await act('POST', `/support/tickets/${id}/close`, undefined, stranger.token)).status).toBe('ERROR');
  expect((await read(id, owner.token)).messages).toHaveLength(1);
  expect((await read(id, admin.token)).accountId).toBe(owner.id);
});

it('an account lists its own tickets, the most recently opened first', async () => {
  const owner = await account('tickets-owner-3@example.com', ['traveller']);
  const other = await account('tickets-other-3@example.com', ['traveller']);
  const first = (await act('POST', '/support/tickets', { subject: 'First', text: 'one' }, owner.token)).result!.id;
  const second = (await act('POST', '/support/tickets', { subject: 'Second', text: 'two' }, owner.token)).result!.id;
  await act('POST', '/support/tickets', { subject: 'Not mine', text: 'three' }, other.token);

  const mine = (await (await request('GET', '/support/tickets/mine', undefined, owner.token)).json()) as Summary[];
  expect(mine.map(each => each.id)).toEqual([second, first]);
  expect(mine.every(each => each.accountId === owner.id)).toBe(true);
});

it('an invalid subject or text is refused, and the administrators list the tickets, by status, oldest first', async () => {
  const owner = await account('tickets-owner-4@example.com', ['traveller']);
  const admin = await account(ADMIN, ['traveller']);

  expect((await act('POST', '/support/tickets', { subject: '   ', text: 'x' }, owner.token)).status).toBe('ERROR');
  expect((await act('POST', '/support/tickets', { subject: 'x'.repeat(201), text: 'x' }, owner.token)).status).toBe(
    'ERROR',
  );
  expect((await act('POST', '/support/tickets', { subject: 'x', text: ' ' }, owner.token)).status).toBe('ERROR');

  const a = (await act('POST', '/support/tickets', { subject: 'Oldest', text: 'a' }, owner.token)).result!.id;
  const b = (await act('POST', '/support/tickets', { subject: 'Newer', text: 'b' }, owner.token)).result!.id;
  await act('POST', `/support/tickets/${b}/close`, undefined, admin.token);

  const everything = (await (
    await request('GET', '/admin/support/tickets', undefined, admin.token)
  ).json()) as Summary[];
  const ids = everything.map(each => each.id);
  expect(ids.indexOf(a)).toBeLessThan(ids.indexOf(b));

  const closed = (await (
    await request('GET', '/admin/support/tickets?status=closed', undefined, admin.token)
  ).json()) as Summary[];
  expect(closed.map(each => each.id)).toContain(b);
  expect(closed.map(each => each.id)).not.toContain(a);

  expect((await request('GET', '/admin/support/tickets?status=frozen', undefined, admin.token)).status).toBe(400);
  expect((await request('GET', '/admin/support/tickets', undefined, owner.token)).status).toBe(403);
  expect((await request('GET', '/admin/support/tickets')).status).toBe(401);
});

it('Accounts → Support: the account Accounts makes keeps the id its sign-up answered, and Support finds its ticket by it', async () => {
  const email = 'tickets-link-5@example.com';
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles: ['traveller'],
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };

  const opened = await act('POST', '/support/tickets', { subject: 'Linked', text: 'by the account id' }, token);
  expect(opened.status).toBe('SUCCESS');
  const ticket = await read(opened.result!.id, token);
  expect(ticket.accountId).toBe(me.id);

  const mine = (await (await request('GET', '/support/tickets/mine', undefined, token)).json()) as Summary[];
  expect(mine.map(each => each.id)).toContain(opened.result!.id);
});
