import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A person who forgot their password sets a new one (ADR 128), over HTTP: anyone asks with an email, and the answer says nothing
 * of whether it has an account; the account is emailed a link, in its language, at most once a minute; the link sets the new
 * password once, signs every session out, and the account is emailed that its password changed. A wrong, spent or replaced link
 * is InvalidPasswordResetLink; a short password is PasswordTooShort and spends nothing.
 */

type OutgoingEmail = { from: string; to: string; subject: string; text: string; html: string; messageId: string };

const FROM = 'Port Ouvert <openstay@exostic.test>';
const PASSWORD = 'a-long-password';
const NEW_PASSWORD = 'a-brand-new-password';
const sent: OutgoingEmail[] = [];

let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({
    databaseUrl: await createEphemeralUrl(),
    mailFrom: FROM,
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

type Settled = { status: string; error?: string; result?: unknown };

async function settled(operationId: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(path: string, body: unknown): Promise<Settled> {
  const accepted = await request('POST', path, body);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId);
}

async function account(email: string, language = 'fr'): Promise<{ id: string; token: string }> {
  expect((await command('/accounts', { email, password: PASSWORD, roles: ['traveller'], language })).status).toBe(
    'SUCCESS',
  );
  const token = await signIn(email, PASSWORD);
  const me = (await (await request('GET', '/accounts/me', undefined, token!)).json()) as { id: string };
  return { id: me.id, token: token! };
}

async function signIn(email: string, password: string): Promise<string | null> {
  const login = await request('POST', '/accounts/login', { email, password });
  return login.status === 200 ? ((await login.json()) as { token: string }).token : null;
}

/** The emails sent to an address with a subject, once `count` of them are there. */
async function emailsTo(to: string, subject: string, count = 1): Promise<OutgoingEmail[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const mine = sent.filter(email => email.to === to && email.subject === subject);
    if (mine.length >= count) return mine;
    await sleep(10);
  }
  throw new Error(`No email "${subject}" was sent to ${to}`);
}

const linkOf = (email: OutgoingEmail) => {
  const found = /\/reset\/#account=([^&\s]+)&token=([A-Za-z0-9_-]{43})/.exec(email.text);
  if (!found) throw new Error('The email carries no link');
  return { accountId: decodeURIComponent(found[1]), token: found[2] };
};

describe('Password reset (ADR 128)', () => {
  it('sends a link, sets the new password through it once, signs every session out and tells the account', async () => {
    const email = 'reset-me@example.com';
    const { id, token: before } = await account(email);

    expect(await command('/accounts/password/reset-request', { email })).toMatchObject({ status: 'SUCCESS' });
    const [reset] = await emailsTo(email, 'Choisir un nouveau mot de passe');
    const link = linkOf(reset);
    expect(link.accountId).toBe(id);
    expect(reset.text).not.toContain('/en/reset/');
    expect(reset.html).toContain('>Choisir un nouveau mot de passe</a>');

    // A password too short spends nothing; a wrong token is refused as an unknown one is.
    expect(await command('/accounts/password/reset', { ...link, password: 'short' })).toMatchObject({
      status: 'ERROR',
      error: 'PasswordTooShort',
    });
    expect(
      await command('/accounts/password/reset', { ...link, token: 'x'.repeat(43), password: NEW_PASSWORD }),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidPasswordResetLink' });
    expect(
      await command('/accounts/password/reset', { ...link, accountId: 'nobody', password: NEW_PASSWORD }),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidPasswordResetLink' });

    expect(await command('/accounts/password/reset', { ...link, password: NEW_PASSWORD })).toMatchObject({
      status: 'SUCCESS',
    });
    // The new password signs in, the old one no more, and the session opened before is signed out.
    expect(await signIn(email, PASSWORD)).toBeNull();
    expect(await signIn(email, NEW_PASSWORD)).toEqual(expect.any(String));
    expect((await request('GET', '/accounts/me', undefined, before)).status).toBe(401);

    // The link works once.
    expect(await command('/accounts/password/reset', { ...link, password: 'yet-another-password' })).toMatchObject({
      status: 'ERROR',
      error: 'InvalidPasswordResetLink',
    });
    const [changed] = await emailsTo(email, 'Votre mot de passe a été changé');
    expect(changed.text).toContain('Toutes les sessions ouvertes avant ont été déconnectées.');
  });

  it('answers an unknown email as a known one, sends nothing to it, and refuses only a malformed email', async () => {
    const before = sent.length;
    expect(await command('/accounts/password/reset-request', { email: 'nobody-here@example.com' })).toMatchObject({
      status: 'SUCCESS',
      result: {},
    });
    expect(await command('/accounts/password/reset-request', { email: 'not an email' })).toMatchObject({
      status: 'ERROR',
      error: 'InvalidEmailFormat',
    });
    await sleep(100);
    expect(sent.slice(before).filter(email => email.to === 'nobody-here@example.com')).toEqual([]);
    expect((await request('POST', '/accounts/password/reset-request', {})).status).toBe(400);
  });

  it('sends one link a minute, in the account’s language, and a new link replaces the one before', async () => {
    const email = 'reset-twice@example.com';
    await account(email, 'en');
    expect(await command('/accounts/password/reset-request', { email })).toMatchObject({ status: 'SUCCESS' });
    expect(await command('/accounts/password/reset-request', { email })).toMatchObject({ status: 'SUCCESS' });
    await sleep(150);
    const links = await emailsTo(email, 'Choose a new password');
    expect(links).toHaveLength(1);
    expect(links[0].text).toContain('/en/reset/#account=');
  });
});
