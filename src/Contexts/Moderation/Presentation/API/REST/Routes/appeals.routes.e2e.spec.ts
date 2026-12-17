import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * A decision on a report is told to the people it concerns, and the owner of an upheld subject appeals it; another administrator
 * than the one who decided confirms or reverses it, and a reversal gives the subject back (ADR 154). Notices are owed only with a
 * notice service: the suite gives a mailer that sends nothing.
 */
const FIRST_ADMIN = 'appeal-admin-1@example.com';
const SECOND_ADMIN = 'appeal-admin-2@example.com';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: `${FIRST_ADMIN},${SECOND_ADMIN}`,
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async () => {},
  });
  administrators = administratorSignUp(suiteDatabaseUrl, `${FIRST_ADMIN},${SECOND_ADMIN}`);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** A command answered at once: its status and its body. */
async function answered(method: string, path: string, body: unknown, token?: string) {
  const response = await request(method, path, body, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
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

async function listing(token: string): Promise<string> {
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
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const value = await read();
    if (done(value)) return value;
    await sleep(10);
  }
  throw new Error('The state expected never came');
}

type Notification = { kind: string; title: string; body: string; url: string };
const notifications = async (person: Person) =>
  (
    (await (await request('GET', '/accounts/me/notifications', undefined, person.token)).json()) as {
      notifications: Notification[];
    }
  ).notifications;

const messages = async (conversationId: string, person: Person) =>
  (
    (await (await request('GET', `/conversations/${conversationId}`, undefined, person.token)).json()) as {
      messages: { id: string }[];
    }
  ).messages.map(each => each.id);

/** A message the traveller wrote, reported by the host, and kept by Moderation: its conversation, its id and the report's. */
async function reportedMessage(n: number) {
  const host = await account(`appeal-host-${n}@example.com`, ['host']);
  const traveller = await account(`appeal-traveller-${n}@example.com`, ['traveller']);
  const conversationId = (
    await command(
      'POST',
      '/conversations',
      { listingId: await listing(host.token), text: 'Pay me on the side' },
      traveller.token,
    )
  ).result!.id;
  const [messageId] = await messages(conversationId, host);
  const reportId = (await command('POST', `/messages/${messageId}/report`, { reason: 'A scam' }, host.token)).result!
    .id;
  const first = await account(FIRST_ADMIN, ['traveller']);
  await eventually(
    () => request('GET', `/admin/reports/${reportId}`, undefined, first.token),
    response => response.status === 200,
  );
  return { host, traveller, conversationId, messageId, reportId, first };
}

describe('Moderation → Notifications', () => {
  it('tells the reporter the outcome without the note, and the owner what was hidden, why and how to appeal', async () => {
    const { host, traveller, reportId, first } = await reportedMessage(1);

    expect(
      await answered('POST', `/admin/reports/${reportId}/uphold`, { note: 'Asks to pay outside Akoste' }, first.token),
    ).toMatchObject({
      status: 200,
    });

    const [owner] = await eventually(
      () => notifications(traveller),
      list => list.some(each => each.kind === 'moderation-decided'),
    );
    expect(owner).toMatchObject({
      kind: 'moderation-decided',
      title: 'A moderation decision concerns you',
      body: 'Your message was hidden from both sides of the conversation.',
      url: `/en/appeal/?report=${reportId}`,
    });
    const [reporter] = await eventually(
      () => notifications(host),
      list => list.some(each => each.kind === 'moderation-decided'),
    );
    expect(reporter).toMatchObject({ title: 'Your report was reviewed' });
    expect(reporter.body).not.toContain('outside Akoste');
  });
});

describe('the appeal of an upheld decision (ADR 154)', () => {
  it('refuses anyone but the owner, a dismissed decision, and a reason of the wrong length; 401 to nobody signed in', async () => {
    const { host, traveller, reportId, first } = await reportedMessage(2);
    expect((await request('POST', `/reports/${reportId}/appeal`, { reason: 'Mine' })).status).toBe(401);
    expect((await request('POST', `/reports/${reportId}/appeal`, {}, traveller.token)).status).toBe(400);

    await answered('POST', `/admin/reports/${reportId}/dismiss`, { note: 'Nothing wrong' }, first.token);
    expect(await answered('POST', `/reports/${reportId}/appeal`, { reason: 'Why?' }, traveller.token)).toMatchObject({
      status: 422,
      body: { error: 'DecisionNotUpheld' },
    });
    expect(await answered('POST', `/reports/${reportId}/appeal`, { reason: 'Why?' }, host.token)).toMatchObject({
      status: 422,
      body: { error: 'NotTheOwner' },
    });

    const other = await reportedMessage(3);
    await answered('POST', `/admin/reports/${other.reportId}/uphold`, { note: 'Rude' }, first.token);
    expect(
      await answered('POST', `/reports/${other.reportId}/appeal`, { reason: '' }, other.traveller.token),
    ).toMatchObject({
      status: 422,
      body: { error: 'InvalidAppealReason' },
    });
    expect(await answered('POST', `/reports/nope/appeal`, { reason: 'Why?' }, other.traveller.token)).toMatchObject({
      status: 404,
    });
  });
});

describe('Moderation → Messaging', () => {
  it('is appealed once by the owner, answered by another administrator, and the message is shown again', async () => {
    const { traveller, conversationId, messageId, reportId, first } = await reportedMessage(4);
    const second = await account(SECOND_ADMIN, ['traveller']);
    await answered('POST', `/admin/reports/${reportId}/uphold`, { note: 'Asks to pay outside Akoste' }, first.token);
    await eventually(
      () => messages(conversationId, traveller),
      ids => !ids.includes(messageId),
    );

    expect(
      await answered('POST', `/admin/reports/${reportId}/appeal/reverse`, { note: 'Not yet' }, second.token),
    ).toMatchObject({ status: 422, body: { error: 'NoOpenAppeal' } });

    expect(
      await answered(
        'POST',
        `/reports/${reportId}/appeal`,
        { reason: 'I asked for a bank transfer on Akoste' },
        traveller.token,
      ),
    ).toEqual({ status: 200, body: { id: reportId, appeal: 'open' } });
    expect(await answered('POST', `/reports/${reportId}/appeal`, { reason: 'Again' }, traveller.token)).toMatchObject({
      status: 422,
      body: { error: 'AlreadyAppealed' },
    });

    const appeals = (await (await request('GET', '/admin/appeals', undefined, second.token)).json()) as Record<
      string,
      unknown
    >[];
    expect(appeals).toContainEqual({
      reportId,
      kind: 'message',
      subjectId: messageId,
      ownerId: traveller.id,
      reason: 'I asked for a bank transfer on Akoste',
      madeAt: expect.any(String),
      decisionNote: 'Asks to pay outside Akoste',
      decidedBy: first.id,
      decidedAt: expect.any(String),
      digest: expect.any(String),
    });
    expect((await request('GET', '/admin/appeals', undefined, traveller.token)).status).toBe(403);
    expect((await request('GET', '/admin/appeals')).status).toBe(401);

    expect(
      await answered(
        'POST',
        `/admin/reports/${reportId}/appeal/reverse`,
        { note: 'A transfer on Akoste' },
        first.token,
      ),
    ).toMatchObject({ status: 422, body: { error: 'CannotAnswerOwnDecision' } });
    expect(
      await answered(
        'POST',
        `/admin/reports/${reportId}/appeal/reverse`,
        { note: 'A transfer on Akoste' },
        traveller.token,
      ),
    ).toMatchObject({ status: 403 });
    expect(
      await answered(
        'POST',
        `/admin/reports/${reportId}/appeal/reverse`,
        { note: 'A transfer on Akoste' },
        second.token,
      ),
    ).toEqual({ status: 200, body: { id: reportId, appeal: 'reversed' } });

    await eventually(
      () => messages(conversationId, traveller),
      ids => ids.includes(messageId),
    );
    const read = (await (await request('GET', `/admin/reports/${reportId}`, undefined, first.token)).json()) as {
      appeal: Record<string, unknown>;
    };
    expect(read.appeal).toMatchObject({ status: 'reversed', note: 'A transfer on Akoste', answeredBy: second.id });
    expect(
      ((await (await request('GET', '/admin/appeals', undefined, second.token)).json()) as { reportId: string }[]).map(
        each => each.reportId,
      ),
    ).not.toContain(reportId);

    const told = await eventually(
      () => notifications(traveller),
      list => list.some(each => each.title === 'Your appeal was reviewed'),
    );
    expect(told[0].body).toBe('Another administrator reviewed your appeal: the decision on your message is reversed.');
  });
});

describe('Moderation → Listings', () => {
  it('publishes again a listing whose suspension is reversed on appeal, by the id the report named it with', async () => {
    const host = await account('appeal-listing-host@example.com', ['host']);
    const traveller = await account('appeal-listing-traveller@example.com', ['traveller']);
    const first = await account(FIRST_ADMIN, ['traveller']);
    const second = await account(SECOND_ADMIN, ['traveller']);
    const listingId = await listing(host.token);
    const { id: reportId } = (await (
      await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token)
    ).json()) as { id: string };
    await answered('POST', `/admin/reports/${reportId}/uphold`, { note: 'Not as shown' }, first.token);
    const status = async () =>
      ((await (await request('GET', `/listings/${listingId}`, undefined, host.token)).json()) as { status: string })
        .status;
    await eventually(status, value => value === 'suspended');

    await answered('POST', `/reports/${reportId}/appeal`, { reason: 'The photos are mine' }, host.token);
    expect(
      await answered('POST', `/admin/reports/${reportId}/appeal/confirm`, { note: 'Still not as shown' }, second.token),
    ).toEqual({ status: 200, body: { id: reportId, appeal: 'confirmed' } });
    expect(await status()).toBe('suspended');
    const told = await eventually(
      () => notifications(host),
      list => list.some(each => each.title === 'Your appeal was reviewed'),
    );
    expect(told[0].body).toContain('the decision on your listing stands');
  });

  it('lifts the suspension when the decision is reversed', async () => {
    const host = await account('appeal-listing-host-2@example.com', ['host']);
    const traveller = await account('appeal-listing-traveller-2@example.com', ['traveller']);
    const first = await account(FIRST_ADMIN, ['traveller']);
    const second = await account(SECOND_ADMIN, ['traveller']);
    const listingId = await listing(host.token);
    const { id: reportId } = (await (
      await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token)
    ).json()) as { id: string };
    await answered('POST', `/admin/reports/${reportId}/uphold`, { note: 'Not as shown' }, first.token);
    const status = async () =>
      ((await (await request('GET', `/listings/${listingId}`, undefined, host.token)).json()) as { status: string })
        .status;
    await eventually(status, value => value === 'suspended');

    await answered('POST', `/reports/${reportId}/appeal`, { reason: 'The photos are mine' }, host.token);
    await answered('POST', `/admin/reports/${reportId}/appeal/reverse`, { note: 'They are' }, second.token);
    await eventually(status, value => value === 'published');
  });
});
