import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A member invites a companion by email with a temporary password (ADR 237), over HTTP: Trips announces the invitation, Accounts
 * makes the account of an address that has none, and Notifications emails it the trip's link and its temporary password. That
 * password signs in to nothing (PasswordChangeRequired) until the person chooses their own; then they sign in and join the trip by
 * its link. An account with its own password is emailed the link alone; an eleventh invitation of a day is TooManyInvitations.
 */

type OutgoingEmail = { from: string; to: string; subject: string; text: string; html: string; messageId: string };

const PASSWORD = 'a-long-password';
const sent: OutgoingEmail[] = [];

let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({
    databaseUrl: await createEphemeralUrl(),
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async email => {
      sent.push(email as OutgoingEmail);
    },
  });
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

type Settled = { status: string; error?: string; result?: { id?: string } };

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

async function command(path: string, body: unknown, token?: string): Promise<Settled> {
  const accepted = await request('POST', path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

const signIn = (email: string, password: string) => request('POST', '/accounts/login', { email, password });

async function account(email: string, language = 'fr'): Promise<{ id: string; token: string }> {
  expect((await command('/accounts', { email, password: PASSWORD, roles: ['traveller'], language })).status).toBe(
    'SUCCESS',
  );
  const token = ((await (await signIn(email, PASSWORD)).json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { id: me.id, token };
}

async function emailsTo(to: string, count = 1): Promise<OutgoingEmail[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const mine = sent.filter(email => email.to === to);
    if (mine.length >= count) return mine;
    await sleep(10);
  }
  throw new Error(`No email was sent to ${to}`);
}

/** French typesetting puts thin and non-breaking spaces before « : » and inside « »: read as plain spaces. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
const temporaryOf = (email: OutgoingEmail) => /: ([A-Za-z0-9]{12})\b/.exec(email.text)?.[1] ?? null;
const joinOf = (email: OutgoingEmail) => /\/trips\/join\/#([A-Za-z0-9_-]+)/.exec(email.text)?.[1] ?? null;

describe('Trips → Accounts (ADR 237)', () => {
  it('invites a companion by email, who signs in with the temporary password once, chooses their own and joins', async () => {
    const owner = await account('invite-owner@example.com', 'en');
    const trip = await command('/trips', { name: 'Atlantic coast', from: '2027-05-02', to: '2027-05-06' }, owner.token);
    expect(trip.status).toBe('SUCCESS');
    const tripId = trip.result!.id!;

    // The transport refuses a missing caller and a body of the wrong shape; the address is the domain's to refuse.
    expect((await request('POST', `/trips/${tripId}/invitation/send`, { email: 'a@example.com' })).status).toBe(401);
    expect((await request('POST', `/trips/${tripId}/invitation/send`, { email: 3 }, owner.token)).status).toBe(400);
    expect(await command(`/trips/${tripId}/invitation/send`, { email: 'not-an-email' }, owner.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidEmailFormat',
    });
    const stranger = await account('invite-stranger@example.com');
    expect(await command(`/trips/${tripId}/invitation/send`, { email: 'b@example.com' }, stranger.token)).toMatchObject(
      { status: 'ERROR', error: 'NotATripMember' },
    );

    // The invitation is answered with its id; the account made for the address reads in the inviter's language.
    const invited = await command(`/trips/${tripId}/invitation/send`, { email: 'new-friend@example.com' }, owner.token);
    expect(invited.status).toBe('SUCCESS');
    expect(invited.result!.id).toEqual(expect.any(String));
    const [email] = await emailsTo('new-friend@example.com');
    expect(email.subject).toContain('Atlantic coast');
    const temporary = temporaryOf(email);
    const join = joinOf(email);
    expect(temporary).not.toBeNull();
    expect(join).not.toBeNull();

    // The temporary password opens nothing but its replacement; a wrong one is refused as any wrong password.
    const required = await signIn('new-friend@example.com', temporary!);
    expect(required.status).toBe(422);
    expect(await required.json()).toMatchObject({ error: 'PasswordChangeRequired' });
    expect((await signIn('new-friend@example.com', 'Wrong2345Pass')).status).toBe(401);
    const replace = (body: object) =>
      command('/accounts/password/replace-temporary', {
        email: 'new-friend@example.com',
        temporaryPassword: temporary,
        password: 'my-very-own-password',
        ...body,
      });
    expect(await replace({ password: 'short' })).toMatchObject({ status: 'ERROR', error: 'PasswordTooShort' });
    expect(await replace({ temporaryPassword: 'Wrong2345Pass' })).toMatchObject({
      status: 'ERROR',
      error: 'SignInRefused',
    });
    expect(await replace({})).toMatchObject({ status: 'SUCCESS' });
    expect((await signIn('new-friend@example.com', temporary!)).status).toBe(401);
    const signedIn = await signIn('new-friend@example.com', 'my-very-own-password');
    expect(signedIn.status).toBe(200);
    const friendToken = ((await signedIn.json()) as { token: string }).token;
    const me = (await (await request('GET', '/accounts/me', undefined, friendToken)).json()) as {
      id: string;
      emailVerified: boolean;
    };
    expect(me.emailVerified).toBe(true);

    // The link in the email joins the trip.
    const joined = await request('POST', `/trip-invitations/${join}/join`, undefined, friendToken);
    expect(joined.status).toBe(200);
    expect(await joined.json()).toEqual({ id: tripId });

    // An account with its own password is sent the link alone, and keeps its password.
    const known = await account('known-friend@example.com');
    expect(
      (await command(`/trips/${tripId}/invitation/send`, { email: 'known-friend@example.com' }, owner.token)).status,
    ).toBe('SUCCESS');
    const [toKnown] = await emailsTo('known-friend@example.com');
    expect(temporaryOf(toKnown)).toBeNull();
    expect(joinOf(toKnown)).toBe(join);
    expect((await signIn('known-friend@example.com', PASSWORD)).status).toBe(200);
    expect(known.id).toEqual(expect.any(String));

    // Ten a day per trip: the eleventh is refused.
    for (let i = 0; i < 8; i++) {
      expect(
        (await command(`/trips/${tripId}/invitation/send`, { email: `many-${i}@example.com` }, owner.token)).status,
      ).toBe('SUCCESS');
    }
    expect(
      await command(`/trips/${tripId}/invitation/send`, { email: 'eleventh@example.com' }, owner.token),
    ).toMatchObject({ status: 'ERROR', error: 'TooManyInvitations' });
  });
});

describe('Accounts → Notifications (ADR 237)', () => {
  it('emails the account the invitation under the id the invitation was answered with', async () => {
    const owner = await account('notice-owner@example.com');
    const tripId = (await command('/trips', { name: 'Pyrénées', from: '2027-06-01', to: '2027-06-04' }, owner.token))
      .result!.id!;
    const invited = await command(
      `/trips/${tripId}/invitation/send`,
      { email: 'notice-friend@example.com' },
      owner.token,
    );
    expect(invited.status).toBe('SUCCESS');
    const [email] = await emailsTo('notice-friend@example.com');
    expect(email.messageId.startsWith(`<${invited.result!.id}@`)).toBe(true);
    expect(plain(email.subject)).toBe('Un membre du voyage vous invite au voyage « Pyrénées »');
  });
});

describe('Accounts → Trips (ADR 237)', () => {
  it('names the member who invited as the trip shows them, from their passport', async () => {
    const owner = await account('named-owner@example.com');
    const passport = await request(
      'PUT',
      '/accounts/me/passport',
      { firstName: 'Camille', lastName: 'Durand', presentation: '', languages: [], city: 'Nantes' },
      owner.token,
    );
    expect(passport.status).toBeLessThan(300);
    if (passport.status === 202) {
      await settled(((await passport.json()) as { operationId: string }).operationId, owner.token);
    }
    const tripId = (await command('/trips', { name: 'Bretagne', from: '2027-08-01', to: '2027-08-04' }, owner.token))
      .result!.id!;
    expect(
      (await command(`/trips/${tripId}/invitation/send`, { email: 'named-friend@example.com' }, owner.token)).status,
    ).toBe('SUCCESS');
    const [email] = await emailsTo('named-friend@example.com');
    expect(plain(email.subject)).toBe('Camille D. vous invite au voyage « Bretagne »');
    expect(plain(email.text)).toContain(
      'Camille D. vous invite à préparer le voyage « Bretagne » ensemble sur Akoste.',
    );
  });
});
