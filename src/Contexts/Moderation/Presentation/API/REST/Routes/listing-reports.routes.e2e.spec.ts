import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A signed-in account reports a listing it can see, once while its report is open. The host cannot report its own listing, and a
 * listing that is not seen does not exist for the caller (ADR 65).
 */
const ADMIN = 'listing-moderator@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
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

async function listing(token: string, publish: boolean): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Porto',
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

describe('Listings → Moderation: a listing is reported', () => {
  it('keeps one open report per account and listing, refuses the host and an unseen listing', async () => {
    const host = await account('lr-host-1@example.com', ['host']);
    const traveller = await account('lr-traveller-1@example.com', ['traveller']);
    const other = await account('lr-traveller-2@example.com', ['traveller']);
    const published = await listing(host.token, true);
    const draft = await listing(host.token, false);

    const made = await request('POST', `/listings/${published}/report`, { reason: 'scam' }, traveller.token);
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: string };
    expect(id).toEqual(expect.any(String));

    const again = await request('POST', `/listings/${published}/report`, { reason: 'inaccurate' }, traveller.token);
    expect(again.status).toBe(422);
    expect(await again.json()).toMatchObject({ error: 'ListingAlreadyReported' });

    const alsoOther = await request('POST', `/listings/${published}/report`, { reason: 'other' }, other.token);
    expect(alsoOther.status).toBe(201);

    const own = await request('POST', `/listings/${published}/report`, { reason: 'scam' }, host.token);
    expect(own.status).toBe(422);
    expect(await own.json()).toMatchObject({ error: 'CannotReportThisListing' });

    const unseen = await request('POST', `/listings/${draft}/report`, { reason: 'scam' }, traveller.token);
    expect(unseen.status).toBe(404);
    expect(await unseen.json()).toMatchObject({ error: 'NotFound' });

    expect((await request('POST', `/listings/${published}/report`, { reason: 'scam' })).status).toBe(401);
  });

  it('refuses a reason outside the list, and details of more than 1,000 characters, by name', async () => {
    const host = await account('lr-host-2@example.com', ['host']);
    const traveller = await account('lr-traveller-3@example.com', ['traveller']);
    const published = await listing(host.token, true);

    const badReason = await request('POST', `/listings/${published}/report`, { reason: 'spam' }, traveller.token);
    expect(badReason.status).toBe(422);
    expect(await badReason.json()).toMatchObject({ error: 'InvalidListingReportReason' });

    const longDetails = await request(
      'POST',
      `/listings/${published}/report`,
      { reason: 'unsafe', details: 'a'.repeat(1001) },
      traveller.token,
    );
    expect(longDetails.status).toBe(422);
    expect(await longDetails.json()).toMatchObject({ error: 'InvalidListingReportDetails' });
  });

  it('makes one open report of two sent at the same moment by the same account', async () => {
    const host = await account('lr-host-3@example.com', ['host']);
    const traveller = await account('lr-traveller-4@example.com', ['traveller']);
    const published = await listing(host.token, true);

    const [first, second] = await Promise.all([
      request('POST', `/listings/${published}/report`, { reason: 'offensive' }, traveller.token),
      request('POST', `/listings/${published}/report`, { reason: 'offensive' }, traveller.token),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 422]);
    const refused = first.status === 422 ? first : second;
    expect(await refused.json()).toMatchObject({ error: 'ListingAlreadyReported' });
  });
});

describe('Accounts → Moderation', () => {
  it('refuses the owner, a manager and a viewer of the organisation a listing is in, and lets a stranger report it', async () => {
    const owner = await account('lr-org-owner@example.com', ['host']);
    const manager = await account('lr-org-manager@example.com', ['traveller']);
    const viewer = await account('lr-org-viewer@example.com', ['traveller']);
    const stranger = await account('lr-org-stranger@example.com', ['traveller']);

    // The organisation is made through the API, and its id is the one that request answered: the listing is moved into it.
    const organisationId = (await command('POST', '/organisations', { name: 'Casa Verde' }, owner.token)).result!.id;
    for (const [email, role] of [
      ['lr-org-manager@example.com', 'manager'],
      ['lr-org-viewer@example.com', 'viewer'],
    ]) {
      await command('POST', `/organisations/${organisationId}/members`, { email, role }, owner.token);
    }
    const published = await listing(owner.token, true);
    await command('POST', `/listings/${published}/move-to-organisation`, { organisationId }, owner.token);

    for (const member of [owner, manager, viewer]) {
      const refused = await request('POST', `/listings/${published}/report`, { reason: 'other' }, member.token);
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ error: 'CannotReportThisListing' });
    }
    expect((await request('POST', `/listings/${published}/report`, { reason: 'other' }, stranger.token)).status).toBe(
      201,
    );
  });
});

describe('Accounts → Moderation (Approvals: a decision runs when the administrator grants it)', () => {
  it('dismisses the report the approval names, with its note, when the administrator grants the approval the request answered', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('lr-approval-host@example.com', ['host']);
    const traveller = await account('lr-approval-traveller@example.com', ['traveller']);
    const published = await listing(host.token, true);
    const made = await request('POST', `/listings/${published}/report`, { reason: 'scam' }, traveller.token);
    const { id: reportId } = (await made.json()) as { id: string };
    const report = (await (await request('GET', `/admin/reports/${reportId}`, undefined, admin.token)).json()) as {
      status: string;
      digest: string;
    };
    expect(report.status).toBe('open');

    // Asked in Accounts, with the note the decision runs with; the id the request answered is the one granted and read.
    const ask = async (operation: string, args: Record<string, unknown>) => {
      const asked = await request(
        'POST',
        '/accounts/me/approvals',
        {
          operation,
          intentionId: reportId,
          digest: report.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
          arguments: args,
        },
        admin.token,
      );
      expect(asked.status).toBe(201);
      return ((await asked.json()) as { id: string }).id;
    };
    const approvalOf = async (id: string) =>
      (await (await request('GET', `/accounts/me/approvals/${id}`, undefined, admin.token)).json()) as {
        status: string;
        result: unknown;
        error: { name: string; status: number } | null;
      };

    // An upholding that does not carry its note runs nothing: granted, it fails by that name, and the report stays open.
    const bare = await ask('UpholdReport', {});
    expect((await command('POST', `/accounts/me/approvals/${bare}/grant`, undefined, admin.token)).status).toBe(
      'SUCCESS',
    );
    expect(await approvalOf(bare)).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalArgumentsMissing', status: 422 },
    });
    expect(
      (
        (await (await request('GET', `/admin/reports/${reportId}`, undefined, admin.token)).json()) as {
          status: string;
        }
      ).status,
    ).toBe('open');

    // The dismissal, granted: Moderation decides it at once, as the administrator, and the approval reads executed.
    const approvalId = await ask('DismissReport', { note: 'Nothing wrong found' });
    expect((await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, admin.token)).status).toBe(
      'SUCCESS',
    );
    expect(await (await request('GET', `/admin/reports/${reportId}`, undefined, admin.token)).json()).toMatchObject({
      id: reportId,
      status: 'dismissed',
    });
    expect(await approvalOf(approvalId)).toMatchObject({
      status: 'executed',
      result: { id: reportId, status: 'dismissed' },
      error: null,
    });
  });
});
