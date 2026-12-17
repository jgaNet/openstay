import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * A suspension is explained (ADR 154): the holder of an account an administrator suspends is told the reason, and told again with the
 * note when it is reinstated; the host of a listing an administrator reinstates is told the note. Notices are owed only with a notice
 * service: the suite gives a mailer that sends nothing.
 */
const ADMIN = 'suspension-notices-admin@example.com';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async () => {},
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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

const signIn = async (email: string) =>
  (
    (await (await request('POST', '/accounts/login', { email, password: 'a-long-password' })).json()) as {
      token: string;
    }
  ).token;

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const token = await signIn(email);
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

type Notification = { kind: string; title: string; body: string; url: string };

async function told(token: string, count: number): Promise<Notification[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const { notifications } = (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as {
      notifications: Notification[];
    };
    const ours = notifications.filter(each => each.kind !== 'welcome');
    if (ours.length >= count) return ours;
    await sleep(10);
  }
  throw new Error(`${count} notifications never came`);
}

describe('Accounts → Notifications', () => {
  it('tells the holder of a suspended account the reason, and the note when it is reinstated', async () => {
    const holder = await account('suspension-notices-holder@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);

    expect(
      (
        await command(
          'POST',
          `/admin/accounts/${holder.id}/suspend`,
          { reason: 'Payments asked outside Akoste' },
          admin.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/admin/accounts/${holder.id}/reinstate`, { note: 'Cleared after review' }, admin.token))
        .status,
    ).toBe('SUCCESS');

    const [reinstated, suspended] = await told(await signIn('suspension-notices-holder@example.com'), 2);
    expect(suspended).toMatchObject({ kind: 'account-suspended', title: 'Your account is suspended' });
    expect(suspended.body).toContain('An administrator of Akoste suspended your account');
    expect(reinstated).toMatchObject({ kind: 'account-reinstated', title: 'Your account is reinstated' });
  });
});

describe('Listings → Notifications', () => {
  it('tells the host of a reinstated listing, by the id its listing was born with', async () => {
    const host = await account('suspension-notices-host@example.com', ['host']);
    const traveller = await account('suspension-notices-traveller@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place by the sea',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const { id: reportId } = (await (
      await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token)
    ).json()) as { id: string };
    await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Not as shown' }, admin.token);
    for (let attempt = 0; attempt < 400; attempt++) {
      const read = (await (await request('GET', `/listings/${listingId}`, undefined, host.token)).json()) as {
        status: string;
      };
      if (read.status === 'suspended') break;
      await sleep(10);
    }

    const reinstated = await request(
      'POST',
      `/admin/listings/${listingId}/reinstate`,
      { note: 'The host showed the place is as listed' },
      admin.token,
    );
    expect(reinstated.status).toBe(200);

    const notices = await told(host.token, 2);
    expect(notices.find(each => each.kind === 'listing-reinstated')).toMatchObject({
      title: 'Your listing is reinstated',
      body: 'An administrator of Akoste lifted the suspension of your listing “A place by the sea”: it is published and bookable again.',
      url: '/en/host/',
    });
    expect(notices.find(each => each.kind === 'moderation-decided')).toMatchObject({
      url: `/en/appeal/?report=${reportId}`,
    });
  });
});
