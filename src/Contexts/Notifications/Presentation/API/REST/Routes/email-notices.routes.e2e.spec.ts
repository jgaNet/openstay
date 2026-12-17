import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Accounts → Notifications, by email. With a mailer (SMTP_HOST in production, a stand-in here) the notices are emails: the code an
 * account asked for goes to the address to verify, under the id Accounts answered for the request, which the email carries as its
 * Message-ID; a notice about an account goes to the address Accounts knows for it when it is sent. The stand-in refuses the first
 * email it is given, as a server that cannot be reached would, and the notice is sent again under the same id.
 */

/** An email as the stand-in mailer is given it. */
type OutgoingEmail = {
  from: string;
  to: string;
  subject: string;
  text: string;
  messageId: string;
  inReplyTo?: string;
  references?: string;
};

const FROM = 'Akoste <akoste@exostic.test>';
const sent: OutgoingEmail[] = [];
let refusedOnce = false;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({
    mailFrom: FROM,
    mailer: async email => {
      if (!refusedOnce) {
        refusedOnce = true;
        throw new Error('421 Service not available');
      }
      sent.push(email);
    },
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});

afterAll(async () => {
  await app.stop();
});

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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function untilSent(found: (email: OutgoingEmail) => boolean): Promise<OutgoingEmail> {
  for (let attempt = 0; attempt < 600; attempt++) {
    const email = sent.find(found);
    if (email) return email;
    await sleep(25);
  }
  throw new Error('The email was never sent');
}

describe('Accounts → Notifications', () => {
  it('emails the code an account asked for to its address, under the id Accounts answered, once the server takes it', async () => {
    const token = await account('verify-by-email@example.com', ['traveller']);

    const asked = await command('POST', '/accounts/me/email/verify-request', undefined, token);
    expect(asked.status).toBe('SUCCESS');
    const verificationId = asked.result!.id;

    const email = await untilSent(email => email.messageId === `<${verificationId}@exostic.test>`);
    expect(email).toMatchObject({
      from: FROM,
      to: 'verify-by-email@example.com',
      subject: expect.stringMatching(/^Your Akoste code: \d{6}$/),
    });
    const code = email.subject.slice(-6);
    expect(email.text).toContain(`    ${code}`);
    expect(sent.filter(each => each.messageId === email.messageId)).toHaveLength(1);
  });

  it('emails a notice about an account to the address Accounts knows for it', async () => {
    const hostToken = await account('host-by-email@example.com', ['host']);
    const travellerToken = await account('traveller-by-email@example.com', ['traveller']);
    const listing = (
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
        hostToken,
      )
    ).result!.id;
    await command('POST', `/listings/${listing}/publish`, undefined, hostToken);

    const written = await command(
      'POST',
      '/conversations',
      { listingId: listing, text: 'Is parking free?' },
      travellerToken,
    );
    expect(written.status).toBe('SUCCESS');

    const email = await untilSent(email => email.to === 'host-by-email@example.com');
    // One thread per conversation (ADR 169): named by its listing (the traveller gave no name yet), following the conversation's
    // root, what happened leading the preview.
    const conversationId = written.result!.id as string;
    expect(email.subject).toBe('A place');
    expect(email.references).toBe(`<conversation-${conversationId}@${email.messageId.split('@')[1]}`);
    expect(email.inReplyTo).toBe(email.references);
    expect(email.text.split('\n')[0]).toMatch(/^New message on Akoste — /);
    expect(sent.some(each => each.to === 'traveller-by-email@example.com')).toBe(false);
  });
});
