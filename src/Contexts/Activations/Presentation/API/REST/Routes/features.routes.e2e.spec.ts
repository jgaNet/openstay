import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * The feature reservations over HTTP (the feature-reservations storm, ADR 222), on a catalogue the suite declares (the release's is
 * empty): an administrator reserves a feature to an organisation and an account until a date, adds, takes out, extends and opens; each
 * decision answered at once, refused by its rule's name, and kept in the audit log; anyone reads the reserved features without their
 * beneficiaries, and a signed-in account its own. The leader's sweep runs every second: a reservation ending within thirty days is told
 * to its beneficiaries. The server is restarted on the same database with a later `CLOCK_OFFSET_DAYS` where a date must have passed.
 */
const ADMIN = 'activations-admin@example.com';
const OWNER = 'activations-owner@example.com';
const MANAGER = 'activations-manager@example.com';
const SOLO = 'activations-solo@example.com';
const VISITOR = 'activations-visitor@example.com';

const FEATURES = [
  { name: 'group-quotes', description: 'Quotes for groups' },
  { name: 'tour-calendar', description: 'A shared calendar for tours' },
  { name: 'host-insights', description: 'Insights on bookings' },
  { name: 'early-bird', description: 'Early bird prices' },
  { name: 'late-checkout', description: 'Late check-out on request' },
  { name: 'night-desk', description: 'A night desk for arrivals' },
];

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    adminEmails: ADMIN,
    reservableFeatures: FEATURES,
    jobsIntervalSeconds: 1,
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async () => {},
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await start(0);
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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** A decision on a feature, answered at once: its status and its body. */
async function decide(path: string, body: unknown, token?: string) {
  const response = await request('POST', `/admin/features${path}`, body, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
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

/** Reads again until the check passes (or the bound ends), so a reaction that runs after a commit is seen. */
async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 600 && !done(value); attempt++) {
    await sleep(10);
    value = await read();
  }
  return value;
}

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

let admin: Person;
let owner: Person;
let manager: Person;
let solo: Person;
let visitor: Person;
let organisationId: string;

beforeAll(async () => {
  admin = await account(ADMIN, ['traveller']);
  owner = await account(OWNER, ['host']);
  manager = await account(MANAGER, ['host']);
  solo = await account(SOLO, ['host']);
  visitor = await account(VISITOR, ['traveller']);
  organisationId = (await command('POST', '/organisations', { name: 'Azul Tours' }, owner.token)).result!.id;
  await command('POST', `/organisations/${organisationId}/members`, { email: MANAGER, role: 'manager' }, owner.token);
});

describe('the reservable features, as an administrator reads and decides them', () => {
  it('lists every feature the code declares, never reserved, with a digest each; anyone else is refused', async () => {
    const list = await request('GET', '/admin/features', undefined, admin.token);
    expect(list.status).toBe(200);
    const features = (await list.json()) as { feature: string; state: string; digest: string }[];
    expect(features.map(each => each.feature)).toEqual(FEATURES.map(each => each.name));
    expect(features[0]).toMatchObject({
      feature: 'group-quotes',
      description: 'Quotes for groups',
      state: 'unreserved',
      until: null,
      beneficiaries: [],
      openedAt: null,
    });
    expect(features[0].digest).toMatch(/^[0-9a-f]{64}$/);

    expect((await request('GET', '/admin/features', undefined, visitor.token)).status).toBe(403);
    expect((await request('GET', '/admin/features')).status).toBe(401);
    expect(await (await request('GET', '/admin/features/nothing-such', undefined, admin.token)).json()).toMatchObject({
      error: 'UnknownFeature',
    });
  });

  it('refuses a reservation by the name of the rule it breaks', async () => {
    const org = { kind: 'organisation', id: organisationId };
    for (const [path, body, status, error] of [
      ['/nothing-such/reserve', { beneficiaries: [org], until: inDays(60) }, 422, 'UnknownFeature'],
      [
        '/group-quotes/reserve',
        { beneficiaries: [{ kind: 'organisation', id: 'no-org' }], until: inDays(60) },
        422,
        'UnknownBeneficiary',
      ],
      [
        '/group-quotes/reserve',
        { beneficiaries: [{ kind: 'person', id: solo.id }], until: inDays(60) },
        422,
        'InvalidBeneficiary',
      ],
      ['/group-quotes/reserve', { beneficiaries: [org], until: inDays(400) }, 422, 'ReservationTooLong'],
      ['/group-quotes/reserve', { beneficiaries: [org], until: inDays(-1) }, 422, 'ReservationEndNotInFuture'],
      ['/group-quotes/beneficiaries', { beneficiary: org }, 422, 'FeatureNotReserved'],
    ] as const) {
      expect(await decide(path, body, admin.token)).toMatchObject({ status, body: { error } });
    }
    expect(
      (await decide('/group-quotes/reserve', { beneficiaries: [org], until: inDays(60) }, visitor.token)).status,
    ).toBe(403);
    expect((await decide('/group-quotes/reserve', { beneficiaries: [org], until: inDays(60) })).status).toBe(401);
    expect((await decide('/group-quotes/reserve', { beneficiaries: [org] }, admin.token)).status).toBe(400);
  });

  it('reserves, adds, takes out and extends, one end shared; the community reads when it opens, never to whom', async () => {
    const end = inDays(90);
    const reserved = await decide(
      '/group-quotes/reserve',
      { beneficiaries: [{ kind: 'organisation', id: organisationId }], until: end },
      admin.token,
    );
    expect(reserved).toEqual({
      status: 200,
      body: {
        feature: 'group-quotes',
        state: 'reserved',
        until: end,
        beneficiaries: [{ kind: 'organisation', id: organisationId }],
      },
    });
    expect(
      await decide(
        '/group-quotes/reserve',
        { beneficiaries: [{ kind: 'account', id: solo.id }], until: end },
        admin.token,
      ),
    ).toMatchObject({ status: 422, body: { error: 'FeatureAlreadyReserved' } });

    expect(
      (await decide('/group-quotes/beneficiaries', { beneficiary: { kind: 'account', id: solo.id } }, admin.token))
        .body,
    ).toMatchObject({
      until: end,
      beneficiaries: [
        { kind: 'organisation', id: organisationId },
        { kind: 'account', id: solo.id },
      ],
    });
    expect(
      await decide('/group-quotes/beneficiaries', { beneficiary: { kind: 'account', id: solo.id } }, admin.token),
    ).toMatchObject({ status: 422, body: { error: 'AlreadyBeneficiary' } });

    expect(
      (await decide(`/group-quotes/beneficiaries/account:${solo.id}/remove`, undefined, admin.token)).body
        .beneficiaries,
    ).toEqual([{ kind: 'organisation', id: organisationId }]);
    expect(await decide(`/group-quotes/beneficiaries/account:${solo.id}/remove`, undefined, admin.token)).toMatchObject(
      {
        status: 422,
        body: { error: 'NotABeneficiary' },
      },
    );

    expect(await decide('/group-quotes/extend', { until: inDays(30) }, admin.token)).toMatchObject({
      body: { error: 'ReservationEndNotLater' },
    });
    const later = inDays(200);
    expect((await decide('/group-quotes/extend', { until: later }, admin.token)).body).toMatchObject({ until: later });

    const reservedNow = (await (await request('GET', '/features/reserved')).json()) as Record<string, unknown>[];
    expect(reservedNow).toContainEqual({ feature: 'group-quotes', description: 'Quotes for groups', until: later });
    expect(JSON.stringify(reservedNow)).not.toContain(organisationId);
  });

  it('opens a feature early for good: it is then never reserved again', async () => {
    await decide(
      '/early-bird/reserve',
      { beneficiaries: [{ kind: 'account', id: solo.id }], until: inDays(100) },
      admin.token,
    );

    expect(await decide('/early-bird/open', undefined, admin.token)).toEqual({
      status: 200,
      body: { feature: 'early-bird', state: 'open', until: expect.any(String), beneficiaries: [] },
    });
    expect(await decide('/early-bird/open', undefined, admin.token)).toMatchObject({
      body: { error: 'FeatureAlreadyOpen' },
    });
    expect(
      await decide('/early-bird/beneficiaries', { beneficiary: { kind: 'account', id: solo.id } }, admin.token),
    ).toMatchObject({ body: { error: 'FeatureAlreadyOpen' } });
    expect(
      (await (await request('GET', '/admin/features/early-bird', undefined, admin.token)).json()) as Record<
        string,
        unknown
      >,
    ).toMatchObject({ state: 'open', beneficiaries: [] });
    expect((await decide('/early-bird/open', { approvalId: 7 }, admin.token)).status).toBe(400);
  });
});

describe('Accounts → Activations', () => {
  it('reserves to the organisation and the account Accounts made, by the ids they were answered, on the administrator’s approval', async () => {
    const feature = (await (await request('GET', '/admin/features/tour-calendar', undefined, admin.token)).json()) as {
      digest: string;
    };
    const end = inDays(120);
    const beneficiaries = [
      { kind: 'organisation', id: organisationId },
      { kind: 'account', id: solo.id },
    ];
    const asked = await request(
      'POST',
      '/accounts/me/approvals',
      {
        operation: 'ReserveFeature',
        intentionId: 'tour-calendar',
        digest: feature.digest,
        expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        arguments: { beneficiaries, until: end },
      },
      admin.token,
    );
    expect(asked.status).toBe(201);
    const approvalId = ((await asked.json()) as { id: string }).id;
    expect((await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, admin.token)).status).toBe(
      'SUCCESS',
    );

    const approval = await until(
      async () =>
        (await (await request('GET', `/accounts/me/approvals/${approvalId}`, undefined, admin.token)).json()) as {
          status: string;
          result: unknown;
        },
      each => each.status === 'executed' || each.status === 'failed',
    );
    expect(approval).toMatchObject({
      status: 'executed',
      result: { feature: 'tour-calendar', state: 'reserved', until: end },
    });
    expect(
      (await (await request('GET', '/admin/features/tour-calendar', undefined, admin.token)).json()) as Record<
        string,
        unknown
      >,
    ).toMatchObject({ state: 'reserved', until: end, beneficiaries });

    // The approval is spent: the same decision with it again is refused by name.
    expect(
      await decide('/tour-calendar/reserve', { beneficiaries, until: end, approvalId }, admin.token),
    ).toMatchObject({ body: { error: 'ApprovalAlreadyUsed' } });

    // The manager reads it through the organisation, the account itself; neither reads the other's.
    const managerReads = (await (await request('GET', '/features/mine', undefined, manager.token)).json()) as {
      feature: string;
      beneficiaries: unknown[];
    }[];
    expect(managerReads.find(each => each.feature === 'tour-calendar')).toEqual({
      feature: 'tour-calendar',
      description: 'A shared calendar for tours',
      until: end,
      beneficiaries: [{ kind: 'organisation', id: organisationId }],
    });
    const soloReads = (await (await request('GET', '/features/mine', undefined, solo.token)).json()) as {
      feature: string;
      beneficiaries: unknown[];
    }[];
    expect(soloReads.find(each => each.feature === 'tour-calendar')?.beneficiaries).toEqual([
      { kind: 'account', id: solo.id },
    ]);
    expect(await (await request('GET', '/features/mine', undefined, visitor.token)).json()).toEqual([]);
    expect((await request('GET', '/features/mine')).status).toBe(401);
  });
});

type Entry = { action: string; subjectId: string; adminId: string; note: string | null };

describe('Activations → Backoffice', () => {
  it('keeps one audit entry per decision, about the feature by the name the decision was asked for', async () => {
    const entries = await until(
      async () =>
        (await (await request('GET', '/admin/audit?subjectId=group-quotes', undefined, admin.token)).json()) as Entry[],
      each => each.length >= 4,
    );
    expect(entries.map(each => each.action).sort()).toEqual([
      'feature-beneficiary-added',
      'feature-beneficiary-removed',
      'feature-reservation-extended',
      'feature-reserved',
    ]);
    expect(
      entries.every(each => each.subjectId === 'group-quotes' && each.adminId === admin.id && each.note === null),
    ).toBe(true);

    const opened = await until(
      async () =>
        (await (await request('GET', '/admin/audit?subjectId=early-bird', undefined, admin.token)).json()) as Entry[],
      each => each.some(entry => entry.action === 'feature-opened'),
    );
    expect(opened.map(each => each.action).sort()).toEqual(['feature-opened', 'feature-reserved']);
  });
});

type Notification = { kind: string; title: string; body: string; url: string };

async function told(token: string, kind: string, description: string): Promise<Notification[]> {
  return until(
    async () =>
      (
        (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as {
          notifications: Notification[];
        }
      ).notifications.filter(each => each.kind === kind && each.body.includes(description)),
    each => each.length > 0,
  );
}

describe('Activations → Notifications', () => {
  it('tells the account and the organisation’s owner and managers, once, thirty days before the reservation ends', async () => {
    await decide(
      '/host-insights/reserve',
      {
        beneficiaries: [
          { kind: 'organisation', id: organisationId },
          { kind: 'account', id: solo.id },
        ],
        until: inDays(20),
      },
      admin.token,
    );

    for (const person of [owner, manager, solo]) {
      const notices = await told(person.token, 'feature-reservation-ending', 'Insights on bookings');
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({ title: 'Reservation ending soon' });
    }
    // The sweep runs again every second: the reservation is told once for its end.
    await sleep(2500);
    expect(await told(solo.token, 'feature-reservation-ending', 'Insights on bookings')).toHaveLength(1);
    expect(
      (
        (await (await request('GET', '/accounts/me/notifications', undefined, visitor.token)).json()) as {
          notifications: Notification[];
        }
      ).notifications.filter(each => each.kind === 'feature-reservation-ending'),
    ).toEqual([]);
  });
});

describe('Accounts → Notifications', () => {
  it('tells the owner and the managers Accounts lists of the organisation it answered, by that id', async () => {
    const teamId = (await command('POST', '/organisations', { name: 'Night Owls' }, solo.token)).result!.id;
    await command('POST', `/organisations/${teamId}/members`, { email: VISITOR, role: 'manager' }, solo.token);

    await decide(
      '/night-desk/reserve',
      { beneficiaries: [{ kind: 'organisation', id: teamId }], until: inDays(25) },
      admin.token,
    );

    for (const person of [solo, visitor]) {
      expect(await told(person.token, 'feature-reservation-ending', 'A night desk for arrivals')).toHaveLength(1);
    }
    expect(
      (
        (await (await request('GET', '/accounts/me/notifications', undefined, owner.token)).json()) as {
          notifications: Notification[];
        }
      ).notifications.filter(each => each.body.includes('A night desk for arrivals')),
    ).toEqual([]);
  });
});

describe('a reservation whose date passed', () => {
  it('reads open to everyone once its date passed, and is never reserved again', async () => {
    await decide(
      '/late-checkout/reserve',
      { beneficiaries: [{ kind: 'account', id: solo.id }], until: inDays(10) },
      admin.token,
    );
    expect(
      ((await (await request('GET', '/features/reserved')).json()) as { feature: string }[]).map(each => each.feature),
    ).toContain('late-checkout');

    await app.stop();
    await start(11);
    const token = await signIn(ADMIN);

    expect(
      ((await (await request('GET', '/features/reserved')).json()) as { feature: string }[]).map(each => each.feature),
    ).not.toContain('late-checkout');
    expect(
      (await (await request('GET', '/admin/features/late-checkout', undefined, token)).json()) as Record<
        string,
        unknown
      >,
    ).toMatchObject({ state: 'open', beneficiaries: [] });
    expect(
      await decide(
        '/late-checkout/reserve',
        { beneficiaries: [{ kind: 'account', id: solo.id }], until: inDays(60) },
        token,
      ),
    ).toMatchObject({ body: { error: 'FeatureAlreadyOpen' } });
  });
});
