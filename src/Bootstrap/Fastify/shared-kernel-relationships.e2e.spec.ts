import { randomUUID } from 'node:crypto';

import { Client } from 'pg';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * The relationships that carry a shared integration event (the contracts AdministratorDecided and ReportUpheld in the shared kernel).
 * Each test makes the thing in the source context through the API, keeps the id that very request answered, and finds the thing in
 * the target context through the API by that same id. Only the Bootstrap helpers are imported here: no domain, application or
 * infrastructure code.
 */

const ADMIN = 'shared-kernel-admin@example.com';
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const COMMENT = 'The flat was clean and the host answered every question at once.';
const GUEST_COMMENT = 'The traveller arrived on time, left the flat tidy and was easy to message.';

let app: FastifyApplication;
let api: string;

/** Starts a server for the describe that calls this: each one has its own database, made here unless the options name one. */
function useApplication(options: () => Parameters<typeof createApplication>[0]): void {
  beforeAll(async () => {
    const databaseUrl = await createEphemeralUrl();
    const given = options();
    app = await createApplication({ databaseUrl, ...given });
    administrators = administratorSignUp(given?.databaseUrl ?? databaseUrl, given?.adminEmails ?? '');
    await app.start(0);
    api = `${app.address}/${app.apiPrefix}`;
  });
  afterAll(() => app.stop());
}

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: unknown };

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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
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

/**
 * Signs an account up (or signs in the one that exists: the describes share a server, so ADMIN is registered once) and reads its id from
 * /accounts/me. The sign-up answers only its operation id, not the account's id, so the id is the account's own, as the other tests read it.
 */
async function signedUp(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  expect(accepted.status).toBe(202);
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Akoste day `days` after the machine's today (UTC). */
const dayAhead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function publishedListing(host: Person, title = 'A place'): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title,
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      host.token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host.token);
  return id;
}

/** An experience drafted, described, placed, given free access, priced free and published by `organiser`: the id its draft answered. */
async function publishedExperience(organiser: Person): Promise<string> {
  const id = (await command('POST', '/experiences', {}, organiser.token)).result!.id;
  const description = { defaultLanguage: 'fr', title: 'Balade', description: 'Le port', categories: ['nature'] };
  const place = {
    latitude: 46.1591,
    longitude: -1.1517,
    address: 'Quai Duperré',
    city: 'La Rochelle',
    country: 'FR',
    timeZone: 'Europe/Paris',
  };
  await command('PUT', `/experiences/${id}`, description, organiser.token);
  await command('PUT', `/experiences/${id}/location`, place, organiser.token);
  await command('PUT', `/experiences/${id}/access`, { mode: 'free' }, organiser.token);
  await command('PUT', `/experiences/${id}/price`, { free: true }, organiser.token);
  expect((await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).status).toBe('SUCCESS');
  return id;
}

/** Waits until a read through the API shows what the reaction to a decision saves: the reaction runs after the decision commits. */
async function eventually(check: () => Promise<boolean>, message: string): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(message);
}

/** An administrator's decision answers once it is done: 200 with its outcome, a refusal named by its rule otherwise. */
async function decided(method: string, path: string, body: unknown, token: string): Promise<Response> {
  const res = await request(method, path, body, token);
  expect(res.status).toBe(200);
  return res;
}

type Entry = { id: string; at: string; adminId: string; action: string; subjectId: string; note: string | null };

/** The entries about a subject, read by the administrator; the decision's entry is written within a few seconds of its answer. */
async function entriesOf(subjectId: string, token: string, action: string): Promise<Entry[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const res = await request('GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token);
    const entries = (await res.json()) as Entry[];
    if (entries.some(each => each.action === action)) return entries;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`No ${action} entry for ${subjectId}`);
}

describe('Accounts → Backoffice', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entries of an account suspended and reinstated, found by the account id the sign-up answered', async () => {
    const hostEmail = 'shared-kernel-accounts-host-1@example.com';
    const accepted = await request('POST', '/accounts', {
      email: hostEmail,
      password: 'a-long-password',
      roles: ['host'],
    });
    const signedUp = await settled(((await accepted.json()) as { operationId: string }).operationId);
    const login = await request('POST', '/accounts/login', { email: hostEmail, password: 'a-long-password' });
    const hostToken = ((await login.json()) as { token: string }).token;
    const hostId = ((await (await request('GET', '/accounts/me', undefined, hostToken)).json()) as { id: string }).id;
    expect(signedUp.status).toBe('SUCCESS');
    expect(hostId).toEqual(expect.any(String));

    const admin = await account(ADMIN, ['traveller']);
    expect((await command('POST', `/admin/accounts/${hostId}/suspend`, { reason: 'Spam' }, admin.token)).status).toBe(
      'SUCCESS',
    );
    expect(
      (await command('POST', `/admin/accounts/${hostId}/reinstate`, { note: 'Appealed' }, admin.token)).status,
    ).toBe('SUCCESS');

    const entries = await entriesOf(hostId, admin.token, 'account-reinstated');
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'account-suspended', adminId: admin.id, subjectId: hostId, note: 'Spam' }),
        expect.objectContaining({
          action: 'account-reinstated',
          adminId: admin.id,
          subjectId: hostId,
          note: 'Appealed',
        }),
      ]),
    );
  });

  it('finds the entry of a suspension by the account id the suspension was made for, with the administrator who made it', async () => {
    const host = await account('shared-kernel-accounts-host-2@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);

    const suspended = await command(
      'POST',
      `/admin/accounts/${host.id}/suspend`,
      { reason: 'Spam again' },
      admin.token,
    );
    expect(suspended.status).toBe('SUCCESS');

    const entries = await entriesOf(host.id, admin.token, 'account-suspended');
    expect(entries.find(each => each.action === 'account-suspended')).toMatchObject({
      adminId: admin.id,
      subjectId: host.id,
      note: 'Spam again',
    });
  });

  it('finds the entries of an account reinstated by the id its sign-up answered, with the administrator the sign-up answered', async () => {
    const host = await signedUp('shared-kernel-accounts-host-3@example.com', ['host']);
    const admin = await signedUp(ADMIN, ['traveller']);

    expect((await command('POST', `/admin/accounts/${host.id}/suspend`, { reason: 'Spam' }, admin.token)).status).toBe(
      'SUCCESS',
    );
    expect(
      (await command('POST', `/admin/accounts/${host.id}/reinstate`, { note: 'Appealed' }, admin.token)).status,
    ).toBe('SUCCESS');

    const entries = await entriesOf(host.id, admin.token, 'account-reinstated');
    expect(entries.find(each => each.action === 'account-reinstated')).toMatchObject({
      adminId: admin.id,
      subjectId: host.id,
      note: 'Appealed',
    });
  });
});

describe('Listings → Backoffice', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entry of a listing reinstated by moderation, found by the listing id the listing request answered', async () => {
    const host = await account('shared-kernel-listings-host-1@example.com', ['host']);
    const reporter = await account('shared-kernel-listings-reporter-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to reinstate');

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'unsafe' }, reporter.token);
    expect(made.status).toBe(201);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/uphold`, { note: 'Breaks the rules' }, admin.token);
    await decided('POST', `/admin/listings/${listingId}/reinstate`, { note: 'Fixed' }, admin.token);

    const entries = await entriesOf(listingId, admin.token, 'listing-reinstated');
    expect(entries.find(each => each.action === 'listing-reinstated')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Fixed',
    });
  });

  it('writes the entry of a listing verified, found by the listing id the listing request answered', async () => {
    const host = await signedUp('shared-kernel-listings-host-3@example.com', ['host']);
    const admin = await signedUp(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to verify');

    await decided('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked' }, admin.token);

    const entries = await entriesOf(listingId, admin.token, 'listing-verified');
    expect(entries.find(each => each.action === 'listing-verified')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Checked',
    });
  });

  it('writes the entry of a verification request refused, found by the listing id the listing request answered, with the reason as its note (feature 106)', async () => {
    const host = await signedUp('shared-kernel-listings-host-4@example.com', ['host']);
    const admin = await signedUp(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place whose verification is refused');
    const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    for (const kind of ['identity', 'home']) {
      const sent = await fetch(`${api}/listings/${listingId}/verification-documents?kind=${kind}&name=${kind}.pdf`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${host.token}` },
        body: Buffer.from(PDF),
      });
      expect(sent.status).toBe(202);
      await settled(((await sent.json()) as { operationId: string }).operationId, host.token);
    }
    expect((await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).status).toBe(
      'SUCCESS',
    );

    await decided(
      'POST',
      `/admin/listings/${listingId}/verification/refuse`,
      { reason: 'The bill names another address' },
      admin.token,
    );

    const entries = await entriesOf(listingId, admin.token, 'listing-verification-refused');
    expect(entries.find(each => each.action === 'listing-verification-refused')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'The bill names another address',
    });
  });
});

describe('Moderation → Backoffice', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entry of a report dismissed, found by the reported listing id', async () => {
    const host = await account('shared-kernel-moderation-host-1@example.com', ['host']);
    const reporter = await account('shared-kernel-moderation-reporter-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to dismiss');

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, reporter.token);
    expect(made.status).toBe(201);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/dismiss`, { note: 'Fine' }, admin.token);

    const entries = await entriesOf(listingId, admin.token, 'report-dismissed');
    expect(entries.find(each => each.action === 'report-dismissed')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Fine',
    });
  });

  it('finds the entry of a report upheld by the reported listing, the report id the report answered being the one upheld', async () => {
    const host = await account('shared-kernel-moderation-host-2@example.com', ['host']);
    const reporter = await account('shared-kernel-moderation-reporter-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to uphold');

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'unsafe' }, reporter.token);
    expect(made.status).toBe(201);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/uphold`, { note: 'Confirmed' }, admin.token);

    const entries = await entriesOf(listingId, admin.token, 'report-upheld');
    expect(entries.find(each => each.action === 'report-upheld')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Confirmed',
    });
  });

  it('writes the entries of a report dismissed and of a report upheld, each found by the listing it was made on', async () => {
    const host = await signedUp('shared-kernel-moderation-host-3@example.com', ['host']);
    const first = await signedUp('shared-kernel-moderation-reporter-3@example.com', ['traveller']);
    const second = await signedUp('shared-kernel-moderation-reporter-4@example.com', ['traveller']);
    const admin = await signedUp(ADMIN, ['traveller']);
    const dismissedListing = await publishedListing(host, 'A place to dismiss again');
    const upheldListing = await publishedListing(host, 'A place to uphold again');

    const dismissed = await request('POST', `/listings/${dismissedListing}/report`, { reason: 'scam' }, first.token);
    const upheld = await request('POST', `/listings/${upheldListing}/report`, { reason: 'unsafe' }, second.token);
    const dismissedId = ((await dismissed.json()) as { id: string }).id;
    const upheldId = ((await upheld.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${dismissedId}/dismiss`, { note: 'Fine' }, admin.token);
    await decided('POST', `/admin/reports/${upheldId}/uphold`, { note: 'Confirmed' }, admin.token);

    const dismissedEntries = await entriesOf(dismissedListing, admin.token, 'report-dismissed');
    expect(dismissedEntries.find(each => each.action === 'report-dismissed')).toMatchObject({
      adminId: admin.id,
      subjectId: dismissedListing,
      note: 'Fine',
    });
    const upheldEntries = await entriesOf(upheldListing, admin.token, 'report-upheld');
    expect(upheldEntries.find(each => each.action === 'report-upheld')).toMatchObject({
      adminId: admin.id,
      subjectId: upheldListing,
      note: 'Confirmed',
    });
  });

  it('finds the entry of a report of an experience upheld by the experience id its draft answered (the experience-catalog storm)', async () => {
    const organiser = await signedUp('shared-kernel-moderation-organiser-1@example.com', ['host']);
    const reporter = await signedUp('shared-kernel-moderation-reporter-5@example.com', ['traveller']);
    const admin = await signedUp(ADMIN, ['traveller']);
    const experienceId = await publishedExperience(organiser);

    const made = await request('POST', `/experiences/${experienceId}/report`, { reason: 'scam' }, reporter.token);
    expect(made.status).toBe(201);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/uphold`, { note: 'Cash only, no activity' }, admin.token);

    const entries = await entriesOf(experienceId, admin.token, 'report-upheld');
    expect(entries.find(each => each.action === 'report-upheld')).toMatchObject({
      adminId: admin.id,
      subjectId: experienceId,
      note: 'Cash only, no activity',
    });
  });
});

describe('Moderation → Listings', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('suspends the listing once, refuses its host to publish it again, and hides it from the public', async () => {
    const host = await account('shared-kernel-listings-host-2@example.com', ['host']);
    const traveller = await account('shared-kernel-listings-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place by the river');

    // The report this request answers is the one upheld: its id is what the administrator names.
    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    expect(made.status).toBe(201);
    const { id: reportId } = (await made.json()) as { id: string };
    expect(reportId).toEqual(expect.any(String));
    expect(reportId).not.toBe(listingId);

    const upheld = await request(
      'POST',
      `/admin/reports/${reportId}/uphold`,
      { note: 'The place is not as shown' },
      admin.token,
    );
    expect(upheld.status).toBe(200);

    const read = async (token?: string) => {
      const response = await request('GET', `/listings/${listingId}`, undefined, token);
      return {
        status: response.status,
        body: (await response.json()) as { status: string; suspendedBy: string | null },
      };
    };
    await eventually(
      async () => (await read(host.token)).body.status === 'suspended',
      'The listing never reached the state expected',
    );
    expect(await read(host.token)).toMatchObject({ status: 200, body: { suspendedBy: 'moderation' } });
    expect((await read()).status).toBe(404);

    expect((await command('POST', `/listings/${listingId}/publish`, undefined, host.token)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${listingId}/suspend`, undefined, host.token)).status).toBe('ERROR');
    expect((await read(host.token)).body).toMatchObject({ status: 'suspended', suspendedBy: 'moderation' });
  });

  it('keeps the listing published when its report is dismissed, found by the listing id the listing request answered', async () => {
    const host = await signedUp('shared-kernel-listings-host-4@example.com', ['host']);
    const traveller = await signedUp('shared-kernel-listings-traveller-4@example.com', ['traveller']);
    const admin = await signedUp(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to keep');

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/dismiss`, { note: 'Not a scam' }, admin.token);
    await entriesOf(listingId, admin.token, 'report-dismissed');

    const read = await request('GET', `/listings/${listingId}`, undefined, host.token);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ status: 'published' });
  });
});

describe('Moderation → Messaging', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  type Conversation = { id: string; messages: { id: string; senderId: string; text: string }[] };

  const readConversation = async (id: string, token: string) => {
    const response = await request('GET', `/conversations/${id}`, undefined, token);
    return { status: response.status, body: (await response.json()) as Conversation };
  };

  const upload = (token: string, conversationId: string, name: string, bytes: Uint8Array) =>
    fetch(`${api}/conversations/${conversationId}/attachments?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
      body: new Uint8Array(bytes),
    });

  const download = (id: string, token: string) =>
    fetch(`${api}/attachments/${id}`, { headers: { authorization: `Bearer ${token}` } });

  const pdf = new TextEncoder().encode('%PDF-1.7\n' + 'pdf body '.repeat(50));

  /** The reaction runs after the upholding commits, so the conversation is read again until the message is gone (or the bound ends). */
  async function untilHidden(conversationId: string, token: string, messageId: string): Promise<Conversation> {
    let body = (await readConversation(conversationId, token)).body;
    for (let attempt = 0; attempt < 200 && body.messages.some(each => each.id === messageId); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      body = (await readConversation(conversationId, token)).body;
    }
    return body;
  }

  it('hides an upheld message from both parties and stops its files being served, once the administrator upholds the report', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-messaging-host-1@example.com', ['host']);
    const traveller = await account('shared-kernel-messaging-traveller-1@example.com', ['traveller']);
    const listingId = await publishedListing(host, 'A place to message about');

    const conversationId = (
      await command('POST', '/conversations', { listingId, text: 'Send money to me' }, traveller.token)
    ).result!.id;
    const uploaded = await upload(traveller.token, conversationId, 'id.pdf', pdf);
    const fileId = ((await uploaded.json()) as { id: string }).id;
    await command(
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'My ID, as requested', attachmentIds: [fileId] },
      traveller.token,
    );
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Welcome' }, host.token);

    const before = (await readConversation(conversationId, host.token)).body;
    const reportedMessage = before.messages.find(each => each.text === 'My ID, as requested')!;
    const reported = await command('POST', `/messages/${reportedMessage.id}/report`, { reason: 'A scam' }, host.token);
    expect(reported.status).toBe('SUCCESS');
    const reportId = reported.result!.id;

    const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Scam confirmed' }, admin.token);
    expect(upheld.status).toBe(200);

    const seenByTraveller = await untilHidden(conversationId, traveller.token, reportedMessage.id);
    expect(seenByTraveller.messages.map(each => each.text)).toEqual(['Send money to me', 'Welcome']);
    expect((await readConversation(conversationId, host.token)).body.messages.map(each => each.id)).not.toContain(
      reportedMessage.id,
    );
    expect((await download(fileId, traveller.token)).status).toBe(404);
    expect((await download(fileId, host.token)).status).toBe(404);
  });

  it('hides the message of the report the report command answered, once that report is upheld by its id', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-messaging-host-2@example.com', ['host']);
    const traveller = await account('shared-kernel-messaging-traveller-2@example.com', ['traveller']);
    const listingId = await publishedListing(host, 'A place for spam');
    const conversationId = (
      await command('POST', '/conversations', { listingId, text: 'Hello there' }, traveller.token)
    ).result!.id;
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Spam to hide' }, traveller.token);

    const message = (await readConversation(conversationId, host.token)).body.messages.find(
      each => each.text === 'Spam to hide',
    )!;
    const reported = await command('POST', `/messages/${message.id}/report`, { reason: 'Spam' }, host.token);
    const reportId = reported.result!.id;
    const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Spam confirmed' }, admin.token);
    expect(upheld.status).toBe(200);

    const seen = await untilHidden(conversationId, traveller.token, message.id);
    expect(seen.messages.map(each => each.id)).not.toContain(message.id);
  });

  it('keeps a message whose report is dismissed, and hides the one upheld, each report found by the message it names', async () => {
    const admin = await signedUp(ADMIN, ['traveller']);
    const host = await signedUp('shared-kernel-messaging-host-3@example.com', ['host']);
    const traveller = await signedUp('shared-kernel-messaging-traveller-3@example.com', ['traveller']);
    const listingId = await publishedListing(host, 'A place with two messages');
    const conversationId = (
      await command('POST', '/conversations', { listingId, text: 'Hello there' }, traveller.token)
    ).result!.id;
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Kept message' }, traveller.token);
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Hidden message' }, traveller.token);

    const messages = (await readConversation(conversationId, host.token)).body.messages;
    const kept = messages.find(each => each.text === 'Kept message')!;
    const hidden = messages.find(each => each.text === 'Hidden message')!;
    const keptReport = await command('POST', `/messages/${kept.id}/report`, { reason: 'Spam' }, host.token);
    const hiddenReport = await command('POST', `/messages/${hidden.id}/report`, { reason: 'Spam' }, host.token);
    await decided('POST', `/admin/reports/${keptReport.result!.id}/dismiss`, { note: 'Fine' }, admin.token);
    await decided('POST', `/admin/reports/${hiddenReport.result!.id}/uphold`, { note: 'Spam' }, admin.token);

    const seen = await untilHidden(conversationId, traveller.token, hidden.id);
    expect(seen.messages.map(each => each.text)).toContain('Kept message');
    expect(seen.messages.map(each => each.text)).not.toContain('Hidden message');
  });
});

describe('Moderation → Reviews', () => {
  let databaseUrl: string;
  let databaseName: string;

  /**
   * A database of its own on the test server, which the two servers of this test share. It is made here, on the server the tests use
   * (`TEST_DATABASE_URL`, else `DATABASE_URL`), because an end-to-end test may import only Bootstrap and libraries.
   */
  async function createDatabase(): Promise<{ url: string; name: string }> {
    const url = new URL(
      process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres',
    );
    const name = `akoste_test_${randomUUID().replaceAll('-', '')}`;
    const admin = new Client({ connectionString: url.toString() });
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE "${name}"`);
    } finally {
      await admin.end();
    }
    url.pathname = `/${name}`;
    return { url: url.toString(), name };
  }

  async function dropDatabase(name: string): Promise<void> {
    const url = new URL(
      process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres',
    );
    const admin = new Client({ connectionString: url.toString() });
    await admin.connect();
    try {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    } finally {
      await admin.end();
    }
  }

  /** The servers of this describe share one database; the clock offset moves the day the reviews are written on. */
  async function start(clockOffsetDays: number) {
    app = await createApplication({
      databaseUrl,
      clockOffsetDays,
      paymentTtlSeconds: YEAR_SECONDS,
      adminEmails: ADMIN,
    });
    administrators = administratorSignUp(databaseUrl, ADMIN);
    await app.start(0);
    api = `${app.address}/${app.apiPrefix}`;
  }

  beforeAll(async () => {
    ({ url: databaseUrl, name: databaseName } = await createDatabase());
  });
  afterEach(() => app.stop());
  afterAll(() => dropDatabase(databaseName));

  /** The Akoste day `days` after the machine's today, as the server reads days (UTC). */
  function day(days: number): string {
    return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  }

  async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
    const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
    const accepted = await request('POST', '/bookings', { quoteId }, token);
    expect(accepted.status).toBe(202);
    return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
  }

  /** The removal is carried from Moderation to Reviews after the upheld decision commits: the reads that show it wait for it. */
  async function until(check: () => Promise<boolean>): Promise<void> {
    for (let attempt = 0; attempt < 400; attempt++) {
      if (await check()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('The removal never reached Reviews');
  }

  it('removes an upheld review from every list and from the ratings, and its author cannot write it again', async () => {
    await start(0);
    const host = await account('shared-kernel-reviews-host-1@example.com', ['host']);
    const traveller = await account('shared-kernel-reviews-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to review');
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    // On day +8 the stay took place and both of its reviews are written, so both are published.
    await start(8);
    const travellerReview = (
      await command(
        'POST',
        `/bookings/${stayed}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
        traveller.token,
      )
    ).result!.id;
    await command('POST', `/bookings/${stayed}/guest-review`, { rating: 5, comment: GUEST_COMMENT }, host.token);

    // The host reports the traveller's review; the administrator reads the report it opened.
    const reportId = (
      await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Not a review' }, host.token)
    ).result!.id;
    let response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    for (let attempt = 0; response.status === 404 && attempt < 200; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    }
    expect(response.status).toBe(200);

    expect(
      ((await (await request('GET', `/listings/${listingId}/reviews`)).json()) as { id: string }[]).map(
        each => each.id,
      ),
    ).toEqual([travellerReview]);

    // The administrator upholds the report: Moderation tells Reviews, which removes the review.
    const upheld = await request(
      'POST',
      `/admin/reports/${reportId}/uphold`,
      { note: 'The review is not about the stay.' },
      admin.token,
    );
    expect(upheld.status).toBe(200);
    await until(
      async () => ((await (await request('GET', `/listings/${listingId}/reviews`)).json()) as unknown[]).length === 0,
    );

    // Removed for everyone, its author included: no list shows it, and the stay's other review is left as it was.
    expect(await (await request('GET', `/listings/${listingId}/reviews`)).json()).toEqual([]);
    const booking = (await (
      await request('GET', `/bookings/${stayed}/reviews`, undefined, traveller.token)
    ).json()) as { traveller: unknown; host: { rating: number } | null };
    expect(booking.traveller).toBeNull();
    expect(booking.host?.rating).toBe(5);
    const guestReviews = (await (
      await request('GET', `/accounts/${traveller.id}/guest-reviews`, undefined, traveller.token)
    ).json()) as { rating: number }[];
    expect(guestReviews.map(each => each.rating)).toEqual([5]);

    // The ratings are those of the reviews that remain: none for the listing and for the host.
    const listed = (await (await request('GET', `/listings/${listingId}`)).json()) as { rating: unknown };
    expect(listed.rating).toBeNull();
    expect(await (await request('GET', `/hosts/${host.id}/rating`)).json()).toEqual({ overall: null, count: 0 });

    // Its author cannot write their one review of the stay again.
    const again = await command(
      'POST',
      `/bookings/${stayed}/review`,
      { cleanliness: 5, accuracy: 5, communication: 5, comment: COMMENT },
      traveller.token,
    );
    expect(again.status).toBe('ERROR');
  });

  it('removes the review of the report the report command answered, once that report is upheld by its id', async () => {
    await start(0);
    const host = await account('shared-kernel-reviews-host-2@example.com', ['host']);
    const traveller = await account('shared-kernel-reviews-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to report');
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(8);
    const travellerReview = (
      await command(
        'POST',
        `/bookings/${stayed}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
        traveller.token,
      )
    ).result!.id;
    await command('POST', `/bookings/${stayed}/guest-review`, { rating: 5, comment: GUEST_COMMENT }, host.token);

    const reportId = (
      await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Not a review' }, host.token)
    ).result!.id;
    const upheld = await request(
      'POST',
      `/admin/reports/${reportId}/uphold`,
      { note: 'Not about the stay' },
      admin.token,
    );
    expect(upheld.status).toBe(200);
    await until(
      async () => ((await (await request('GET', `/listings/${listingId}/reviews`)).json()) as unknown[]).length === 0,
    );
    expect(await (await request('GET', `/listings/${listingId}/reviews`)).json()).toEqual([]);
  });

  it('keeps a review whose report is dismissed, found by the review id the review command answered', async () => {
    await start(0);
    const host = await signedUp('shared-kernel-reviews-host-3@example.com', ['host']);
    const traveller = await signedUp('shared-kernel-reviews-traveller-3@example.com', ['traveller']);
    const admin = await signedUp(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place to keep a review');
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(8);
    const travellerReview = (
      await command(
        'POST',
        `/bookings/${stayed}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
        traveller.token,
      )
    ).result!.id;
    await command('POST', `/bookings/${stayed}/guest-review`, { rating: 5, comment: GUEST_COMMENT }, host.token);
    const reportId = (
      await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Not a review' }, host.token)
    ).result!.id;
    let response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    for (let attempt = 0; response.status === 404 && attempt < 200; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    }
    expect(response.status).toBe(200);

    await decided('POST', `/admin/reports/${reportId}/dismiss`, { note: 'It is a review' }, admin.token);

    expect(
      ((await (await request('GET', `/listings/${listingId}/reviews`)).json()) as { id: string }[]).map(
        each => each.id,
      ),
    ).toEqual([travellerReview]);
  });
});

describe('Accounts → Regulations (Administrators)', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('sets a city rule for the administrator Accounts answered the sign-up with, and refuses an account that is not one', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const visitor = await account('shared-kernel-regulations-visitor-1@example.com', ['traveller']);
    const rule = { required: true, pattern: '[A-Z]{2}\\d{3}' };

    expect((await request('PUT', '/admin/cities/Porto/registration', rule, visitor.token)).status).toBe(403);
    const set = await decided('PUT', '/admin/cities/Porto/registration', rule, admin.token);
    expect(await set.json()).toEqual(rule);

    // The decision names the administrator by the id Accounts answered, and the rule is read by the city.
    const entries = await entriesOf('porto', admin.token, 'city-registration-set');
    expect(entries.find(each => each.action === 'city-registration-set')).toMatchObject({
      adminId: admin.id,
      subjectId: 'porto',
      note: null,
    });
    expect(await (await request('GET', '/cities/PORTO/registration')).json()).toEqual(rule);
  });

  it("reads a city's tourist tax rules by day for the administrator Accounts answered the sign-up with, and refuses an account that is not one", async () => {
    const admin = await account(ADMIN, ['traveller']);
    const visitor = await account('shared-kernel-regulations-visitor-2@example.com', ['traveller']);
    const rule = { kind: 'per-guest-night', amount: 200, from: '2027-11-01' };

    expect((await request('GET', '/admin/cities/Viseu/tourist-tax', undefined, visitor.token)).status).toBe(403);
    await decided('PUT', '/admin/cities/Viseu/tourist-tax', rule, admin.token);
    const read = await request('GET', '/admin/cities/viseu/tourist-tax', undefined, admin.token);
    expect(await read.json()).toEqual([
      { from: '2027-11-01', kind: 'per-guest-night', amount: 200, childrenUnder: null },
    ]);
  });

  it('sets a city night cap for the administrator Accounts answered the sign-up with, and refuses an account that is not one', async () => {
    const admin = await signedUp(ADMIN, ['traveller']);
    const visitor = await signedUp('shared-kernel-regulations-visitor-3@example.com', ['traveller']);

    expect((await request('PUT', '/admin/cities/Ghent/night-cap', { nights: 30 }, visitor.token)).status).toBe(403);
    await decided('PUT', '/admin/cities/Ghent/night-cap', { nights: 30 }, admin.token);
    expect(await (await request('GET', '/admin/cities/ghent/night-cap', undefined, admin.token)).json()).toEqual({
      nights: 30,
    });

    const entries = await entriesOf('ghent', admin.token, 'city-night-cap-set');
    expect(entries.find(each => each.action === 'city-night-cap-set')).toMatchObject({
      adminId: admin.id,
      subjectId: 'ghent',
      note: null,
    });
  });
});

describe('Regulations → Backoffice', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entry of a city rule set, found by the city it was set for, and reads the rule the same city answers', async () => {
    const admin = await account(ADMIN, ['traveller']);

    await decided('PUT', '/admin/cities/Madrid/registration', { required: false, pattern: null }, admin.token);
    const set = await decided(
      'PUT',
      '/admin/cities/Madrid/registration',
      { required: true, pattern: '\\d{6}' },
      admin.token,
    );
    expect(set.status).toBe(200);

    const entries = await entriesOf('madrid', admin.token, 'city-registration-set');
    expect(entries.filter(each => each.action === 'city-registration-set')).toHaveLength(2);
    expect(entries.find(each => each.action === 'city-registration-set')).toMatchObject({
      adminId: admin.id,
      subjectId: 'madrid',
      note: null,
    });
    expect(await (await request('GET', '/cities/madrid/registration')).json()).toEqual({
      required: true,
      pattern: '\\d{6}',
    });
  });

  it('writes the entries of a city night cap set and lifted, found by the city in lower case, with the administrator the sign-up answered and no note', async () => {
    const admin = await signedUp(ADMIN, ['traveller']);

    await decided('PUT', '/admin/cities/Bruges/night-cap', { nights: 10 }, admin.token);
    await decided('PUT', '/admin/cities/Bruges/night-cap', { nights: null }, admin.token);

    await eventually(
      async () =>
        (await entriesOf('bruges', admin.token, 'city-night-cap-set')).filter(
          each => each.action === 'city-night-cap-set',
        ).length === 2,
      'The two entries of the city were never written',
    );
    const entries = (await entriesOf('bruges', admin.token, 'city-night-cap-set')).filter(
      each => each.action === 'city-night-cap-set',
    );
    expect(entries).toHaveLength(2);
    expect(entries.every(each => each.adminId === admin.id && each.subjectId === 'bruges' && each.note === null)).toBe(
      true,
    );
  });
});

describe('Regulations → Backoffice: the pass-through countries (feature 90)', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entry of the card fee countries set, found by the subject fee-pass-through, with the administrator the sign-up answered and no note', async () => {
    const admin = await account(ADMIN, ['traveller']);

    const first = await decided('PUT', '/admin/fee-pass-through', { countries: ['DE', 'AT'] }, admin.token);
    expect(await first.json()).toEqual({ countries: ['AT', 'DE'] });
    await decided('PUT', '/admin/fee-pass-through', { countries: ['FR'] }, admin.token);

    const entries = await entriesOf('fee-pass-through', admin.token, 'fee-pass-through-set');
    expect(entries.filter(each => each.action === 'fee-pass-through-set')).toHaveLength(2);
    expect(entries.find(each => each.action === 'fee-pass-through-set')).toMatchObject({
      adminId: admin.id,
      subjectId: 'fee-pass-through',
      note: null,
    });
    expect(await (await request('GET', '/admin/fee-pass-through', undefined, admin.token)).json()).toEqual({
      countries: ['FR'],
    });
  });
});

describe('Pricing → Backoffice', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entry of the exchange rates set, found by the subject rates, with the administrator the sign-up answered and no note', async () => {
    const admin = await account(ADMIN, ['traveller']);

    const set = await decided('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85, JPY: 160 } }, admin.token);
    expect(await set.json()).toEqual({ base: 'EUR', rates: { GBP: 0.85, JPY: 160 } });

    const entries = await entriesOf('rates', admin.token, 'rates-set');
    expect(entries.find(each => each.action === 'rates-set')).toMatchObject({
      adminId: admin.id,
      subjectId: 'rates',
      note: null,
    });
    expect(await (await request('GET', '/rates')).json()).toEqual({ base: 'EUR', rates: { GBP: 0.85, JPY: 160 } });
  });

  it('writes an entry each time the exchange rates are set, found by the subject rates, with the administrator the sign-up answered', async () => {
    const admin = await signedUp(ADMIN, ['traveller']);
    // The describe shares its server with the test before this one, which also sets the rates: count from this test's own baseline.
    const countRates = async () =>
      ((await (await request('GET', '/admin/audit?subjectId=rates', undefined, admin.token)).json()) as Entry[]).filter(
        each => each.action === 'rates-set',
      ).length;
    const before = await countRates();

    await decided('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.8 } }, admin.token);
    await decided('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85 } }, admin.token);

    await eventually(
      async () => (await countRates()) === before + 2,
      'The two entries of the rates were never written',
    );
    const entries = (await entriesOf('rates', admin.token, 'rates-set')).filter(each => each.action === 'rates-set');
    expect(entries.length).toBeGreaterThanOrEqual(before + 2);
    expect(entries.every(each => each.adminId === admin.id && each.subjectId === 'rates' && each.note === null)).toBe(
      true,
    );
  });
});

describe('Support → Backoffice', () => {
  // A claim is opened after its stay took place, so the server is restarted on the same database with a later clock (as claims do).
  let databaseUrl: string;
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const startAt = async (clockOffsetDays: number) => {
    app = await createApplication({
      databaseUrl,
      clockOffsetDays,
      adminEmails: ADMIN,
      paymentTtlSeconds: YEAR_SECONDS,
    });
    administrators = administratorSignUp(databaseUrl, ADMIN);
    await app.start(0);
    api = `${app.address}/${app.apiPrefix}`;
  };
  beforeAll(async () => {
    databaseUrl = await createEphemeralUrl();
  });
  afterEach(() => app.stop());

  it('writes the entry of a claim decided, found by the claim id the opening answered, with the administrator who decided it', async () => {
    await startAt(0);
    const host = await account('shared-kernel-support-host-1@example.com', ['host']);
    const traveller = await account('shared-kernel-support-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place with a claim');
    const quoteId = (
      await command('POST', '/quotes', { listingId, checkIn: day(1), checkOut: day(3), guests: 2 }, traveller.token)
    ).result!.id;
    const bookingAccepted = await request('POST', '/bookings', { quoteId }, traveller.token);
    expect(bookingAccepted.status).toBe(202);
    const bookingId = (
      await settled(((await bookingAccepted.json()) as { operationId: string }).operationId, traveller.token)
    ).result!.id;
    await app.stop();

    await startAt(4);
    const opened = await decided(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 300, description: 'The window was broken.' },
      traveller.token,
    );
    const claimId = ((await opened.json()) as { id: string }).id;
    expect(claimId).toEqual(expect.any(String));
    expect((await request('POST', `/claims/${claimId}/answer`, { text: 'We replaced it.' }, host.token)).status).toBe(
      200,
    );
    expect(
      (await request('POST', `/admin/claims/${claimId}/decide`, { outcome: 'host', note: 'Replaced' }, admin.token))
        .status,
    ).toBe(200);

    const entries = await entriesOf(claimId, admin.token, 'claim-decided');
    expect(entries.find(each => each.action === 'claim-decided')).toMatchObject({
      adminId: admin.id,
      subjectId: claimId,
      note: 'Replaced',
    });
  });

  it('writes the entry of a claim decided for the traveller, found by the claim id the opening answered, with the administrator who decided it', async () => {
    await startAt(0);
    const host = await account('shared-kernel-support-host-2@example.com', ['host']);
    const traveller = await account('shared-kernel-support-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host, 'A place with a claim for the traveller');
    const quoteId = (
      await command('POST', '/quotes', { listingId, checkIn: day(1), checkOut: day(3), guests: 2 }, traveller.token)
    ).result!.id;
    const bookingAccepted = await request('POST', '/bookings', { quoteId }, traveller.token);
    expect(bookingAccepted.status).toBe(202);
    const bookingId = (
      await settled(((await bookingAccepted.json()) as { operationId: string }).operationId, traveller.token)
    ).result!.id;
    await app.stop();

    await startAt(4);
    const opened = await decided(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 300, description: 'The heating did not work.' },
      traveller.token,
    );
    const claimId = ((await opened.json()) as { id: string }).id;
    expect((await request('POST', `/claims/${claimId}/answer`, { text: 'It was fixed.' }, host.token)).status).toBe(
      200,
    );
    expect(
      (
        await request(
          'POST',
          `/admin/claims/${claimId}/decide`,
          { outcome: 'traveller', note: 'Refund due' },
          admin.token,
        )
      ).status,
    ).toBe(200);

    const entries = await entriesOf(claimId, admin.token, 'claim-decided');
    expect(entries.find(each => each.action === 'claim-decided')).toMatchObject({
      adminId: admin.id,
      subjectId: claimId,
      note: 'Refund due',
    });
  });
});

describe('Sustainability → Backoffice', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entries of running costs entered, found by the month they were entered for, with the administrator who entered them', async () => {
    const admin = await account(ADMIN, ['traveller']);

    await decided('PUT', '/admin/running-costs/2026-10', { amount: 50000 }, admin.token);
    const again = await decided('PUT', '/admin/running-costs/2026-10', { amount: 12000 }, admin.token);
    expect(await again.json()).toEqual({ month: '2026-10', amount: 12000 });

    // Each entry is written within a few seconds of its answer, the second one after the first.
    await eventually(
      async () =>
        (await entriesOf('2026-10', admin.token, 'running-costs-set')).filter(
          each => each.action === 'running-costs-set',
        ).length === 2,
      'The two entries of the month were never written',
    );
    const entries = await entriesOf('2026-10', admin.token, 'running-costs-set');
    expect(entries.find(each => each.action === 'running-costs-set')).toMatchObject({
      adminId: admin.id,
      subjectId: '2026-10',
      note: null,
    });
  });

  it('writes the entry of the running costs of one month, found by the month, with the administrator the sign-up answered', async () => {
    const admin = await signedUp(ADMIN, ['traveller']);

    await decided('PUT', '/admin/running-costs/2026-09', { amount: 40000 }, admin.token);

    const entries = await entriesOf('2026-09', admin.token, 'running-costs-set');
    expect(entries.find(each => each.action === 'running-costs-set')).toMatchObject({
      adminId: admin.id,
      subjectId: '2026-09',
      note: null,
    });
  });
});

describe('Payments → Backoffice', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('writes the entries of the payouts paused and resumed, found at the subject payouts, with the administrator the sign-up answered', async () => {
    const admin = await signedUp(ADMIN, ['traveller']);

    await decided('POST', '/admin/payouts/pause', { reason: 'fraud under way' }, admin.token);
    const paused = await entriesOf('payouts', admin.token, 'payouts-paused');
    expect(paused.find(each => each.action === 'payouts-paused')).toMatchObject({
      adminId: admin.id,
      subjectId: 'payouts',
      note: 'fraud under way',
    });

    await decided('POST', '/admin/payouts/resume', undefined, admin.token);
    const resumed = await entriesOf('payouts', admin.token, 'payouts-resumed');
    expect(resumed.find(each => each.action === 'payouts-resumed')).toMatchObject({
      adminId: admin.id,
      subjectId: 'payouts',
      note: null,
    });
  });
});

describe('Regulations → Listings (CityRegistrations, CityTouristTaxes): the tourist tax an administrator sets for a city is shown on the listing the request answered (CityTouristTaxes)', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it("shows the city's rule on the listing found by the id the listing request answered, whatever the case of the city, and null before one is set", async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-tax-host-1@example.com', ['host']);
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Setubal',
          city: 'Setubal',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;

    const before = (await (await request('GET', `/listings/${id}`, undefined, host.token)).json()) as {
      cityTouristTax: unknown;
    };
    expect(before.cityTouristTax).toBeNull();

    const rule = { kind: 'per-guest-night', amount: 250 };
    const set = await decided('PUT', '/admin/cities/SETUBAL/tourist-tax', rule, admin.token);
    expect(await set.json()).toEqual({ kind: 'per-guest-night', amount: 250, childrenUnder: null });

    const after = (await (await request('GET', `/listings/${id}`, undefined, host.token)).json()) as {
      id: string;
      cityTouristTax: unknown;
    };
    expect(after.id).toBe(id);
    expect(after.cityTouristTax).toEqual({ kind: 'per-guest-night', amount: 250, childrenUnder: null });
  });

  it('shows on the listing the rule in force today, and not a rule that starts on a later day', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-tax-host-4@example.com', ['host']);
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Faro',
          city: 'Faro',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;

    await decided(
      'PUT',
      '/admin/cities/Faro/tourist-tax',
      { kind: 'per-guest-night', amount: 100, from: '2027-10-10' },
      admin.token,
    );
    const listed = (await (await request('GET', `/listings/${id}`, undefined, host.token)).json()) as {
      cityTouristTax: unknown;
    };
    expect(listed.cityTouristTax).toBeNull();
  });
});

describe('Regulations → Pricing (CityTouristTaxes, PassThroughCountries): a quote of a city with a tourist tax rule applies the rule in place of the host’s figure (CityTouristTaxes)', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('prices the tax of the quote the quote request answered by the city rule, and the host’s figure before a rule is set', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-tax-host-2@example.com', ['host']);
    const traveller = await account('shared-kernel-tax-traveller-2@example.com', ['traveller']);
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Aveiro',
          city: 'Aveiro',
          capacity: 4,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;
    await command('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 100 }, host.token);
    await command('POST', `/listings/${id}/publish`, undefined, host.token);
    const taxOf = async (quoteId: string) =>
      (
        (await (await request('GET', `/quotes/${quoteId}`, undefined, traveller.token)).json()) as {
          lines: { label: string; amount: number }[];
        }
      ).lines.find(line => line.label === 'Tourist tax')?.amount;

    // Before the city has a rule: the host's 1.00 for each of 3 guests.
    const before = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-10-10', checkOut: '2027-10-11', guests: 3 },
      traveller.token,
    );
    expect(await taxOf(before.result!.id as string)).toBe(300);

    await decided(
      'PUT',
      '/admin/cities/aveiro/tourist-tax',
      { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 },
      admin.token,
    );
    // 9 000 ÷ 3 guests × 5 % = 150 per guest; the child is exempt, so 2 taxable guests pay 300.
    const after = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-10-10', checkOut: '2027-10-11', guests: 3, children: 1 },
      traveller.token,
    );
    expect(await taxOf(after.result!.id as string)).toBe(300);
  });

  it('taxes each night of the quote by the rule from its day, the quote request answered by its id', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-tax-host-5@example.com', ['host']);
    const traveller = await account('shared-kernel-tax-traveller-5@example.com', ['traveller']);
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Leiria',
          city: 'Leiria',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;
    await command('POST', `/listings/${id}/publish`, undefined, host.token);
    await decided(
      'PUT',
      '/admin/cities/leiria/tourist-tax',
      { kind: 'per-guest-night', amount: 100, from: '2027-10-10' },
      admin.token,
    );
    await decided(
      'PUT',
      '/admin/cities/leiria/tourist-tax',
      { kind: 'per-guest-night', amount: 200, from: '2027-10-11' },
      admin.token,
    );

    // 2 guests on the 10th at 1.00 each is 200; on the 11th at 2.00 each is 400.
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-10-10', checkOut: '2027-10-12', guests: 2 },
      traveller.token,
    );
    const quote = (await (await request('GET', `/quotes/${quoted.result!.id}`, undefined, traveller.token)).json()) as {
      lines: { label: string; amount: number }[];
    };
    expect(quote.lines.find(line => line.label === 'Tourist tax')?.amount).toBe(600);
  });
});

describe('Pricing → Booking (ExchangeRates, StayPrices): the stay price a season sets is the one a city’s tourist tax is worked out from (StayPrices)', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('takes the tax of the quote from the season’s price of the night, not the listing’s nightly price', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-tax-host-3@example.com', ['host']);
    const traveller = await account('shared-kernel-tax-traveller-3@example.com', ['traveller']);
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Evora',
          city: 'Evora',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;
    await command('POST', `/listings/${id}/publish`, undefined, host.token);
    await decided(
      'PUT',
      '/admin/cities/evora/tourist-tax',
      { kind: 'percent', percent: 5, capPerGuestNight: 1000 },
      admin.token,
    );
    await command(
      'POST',
      `/listings/${id}/seasonal-prices`,
      { from: '2027-10-10', to: '2027-10-11', nightlyPrice: 12000 },
      host.token,
    );

    // 12 000 ÷ 2 guests × 5 % = 300 per guest, times 2 guests = 600; the listing's own 9 000 would have given 450.
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-10-10', checkOut: '2027-10-11', guests: 2 },
      traveller.token,
    );
    const quote = (await (await request('GET', `/quotes/${quoted.result!.id}`, undefined, traveller.token)).json()) as {
      lines: { label: string; amount: number }[];
    };
    expect(quote.lines.find(line => line.label === 'Tourist tax')?.amount).toBe(600);
    expect(quote.lines.find(line => line.label === 'Nights')?.amount).toBe(12000);
  });

  it("taxes a night before the city's first rule at the host's figure, and a night after it by the rule in force", async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('shared-kernel-tax-host-6@example.com', ['host']);
    const traveller = await account('shared-kernel-tax-traveller-6@example.com', ['traveller']);
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Coimbra',
          city: 'Coimbra',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;
    await command('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 100 }, host.token);
    await command('POST', `/listings/${id}/publish`, undefined, host.token);
    await decided(
      'PUT',
      '/admin/cities/coimbra/tourist-tax',
      { kind: 'per-guest-night', amount: 300, from: '2027-10-11' },
      admin.token,
    );

    // The 10th has no rule: 2 guests at the host's 1.00 is 200. The 11th: 2 guests at 3.00 is 600.
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-10-10', checkOut: '2027-10-12', guests: 2 },
      traveller.token,
    );
    const quote = (await (await request('GET', `/quotes/${quoted.result!.id}`, undefined, traveller.token)).json()) as {
      lines: { label: string; amount: number }[];
    };
    expect(quote.lines.find(line => line.label === 'Tourist tax')?.amount).toBe(800);
  });
});

describe('Accounts → Booking (Collaborators, ContactDetails, Hosts, Travellers)', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('quotes and books for the traveller the sign-up answered, and shows the booking to that traveller and to its host, found by the booking id', async () => {
    const host = await signedUp('shared-kernel-booking-host-1@example.com', ['host']);
    const traveller = await signedUp('shared-kernel-booking-traveller-1@example.com', ['traveller']);
    const listingId = await publishedListing(host, 'A place to book');
    const stay = { listingId, checkIn: dayAhead(1), checkOut: dayAhead(3), guests: 2 };

    // Only a traveller is given a quote: the host's request is refused.
    expect((await command('POST', '/quotes', stay, host.token)).status).toBe('ERROR');

    const quoteId = (await command('POST', '/quotes', stay, traveller.token)).result!.id;
    const accepted = await request('POST', '/bookings', { quoteId }, traveller.token);
    expect(accepted.status).toBe(202);
    const bookingId = (await settled(((await accepted.json()) as { operationId: string }).operationId, traveller.token))
      .result!.id;

    const mine = (await (await request('GET', '/bookings/mine', undefined, traveller.token)).json()) as {
      id: string;
    }[];
    expect(mine.map(each => each.id)).toContain(bookingId);
    const hosted = (await (
      await request('GET', `/hosts/me/bookings?from=${dayAhead(0)}&to=${dayAhead(5)}`, undefined, host.token)
    ).json()) as {
      id: string;
    }[];
    expect(hosted.map(each => each.id)).toContain(bookingId);
  });
});

describe('Listings → Booking (ListingTerms)', () => {
  useApplication(() => ({ adminEmails: ADMIN }));

  it('quotes the listing the listing request answered, by its id, at the terms the host set', async () => {
    const host = await signedUp('shared-kernel-listing-terms-host-1@example.com', ['host']);
    const traveller = await signedUp('shared-kernel-listing-terms-traveller-1@example.com', ['traveller']);
    const listingId = await publishedListing(host, 'A place with terms');

    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: dayAhead(1), checkOut: dayAhead(3), guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const quote = (await (await request('GET', `/quotes/${quoteId}`, undefined, traveller.token)).json()) as {
      listingId: string;
      total: number;
    };

    expect(quote).toMatchObject({ listingId });
    // Two nights at the host's nightly price (10000) are at least that much.
    expect(quote.total).toBeGreaterThanOrEqual(20000);
  });
});
// feature 100: the audit log's actions grew by payouts-paused and payouts-resumed
