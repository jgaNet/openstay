import webpush from 'web-push';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Notifications' push channel (ADR 129), over HTTP. A browser reads the key, subscribes the device it is on for the signed-in
 * account, and from then on a notice that is owed to that account and pushed (a new message here) is pushed to the device once its
 * email is accepted, worded in the notice's language with the page to open. A device the push service says is gone is ended; an
 * account turns its own device off, and nobody else's.
 */

type Pushed = { endpoint: string; payload: { title: string; body: string; url: string; tag: string } };
type OutgoingEmail = { to: string; subject: string };

const keys = webpush.generateVAPIDKeys();
const pushed: Pushed[] = [];
const sent: OutgoingEmail[] = [];
const GONE = 'https://push.example.test/gone-device';
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({
    mailFrom: 'Port Ouvert <openstay@exostic.test>',
    mailer: async email => {
      sent.push(email);
    },
    vapidPublicKey: keys.publicKey,
    vapidPrivateKey: keys.privateKey,
    webOrigins: ['https://openstay.example.test'],
    pushSender: async (device, payload) => {
      pushed.push({ endpoint: device.endpoint, payload: JSON.parse(payload) as Pushed['payload'] });
      return device.endpoint === GONE ? 410 : 201;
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

type Settled = { status: string; result?: { id: string }; error?: string };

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

async function until<T>(found: () => T | undefined, what: string): Promise<T> {
  for (let attempt = 0; attempt < 600; attempt++) {
    const value = found();
    if (value) return value;
    await sleep(25);
  }
  throw new Error(`${what} never happened`);
}

const device = (endpoint: string) => ({
  endpoint,
  keys: {
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
});

describe('the push channel', () => {
  it('answers the key a browser subscribes with, to anyone', async () => {
    const answer = await request('GET', '/push-subscriptions/key');
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ publicKey: keys.publicKey });
  });

  it('subscribes a device for its account only, once, and refuses what is not a subscription', async () => {
    expect(
      (await request('POST', '/accounts/me/push-subscriptions', device('https://push.example.test/a'))).status,
    ).toBe(401);

    const token = await account('push-once@example.com', ['traveller']);
    const first = await request(
      'POST',
      '/accounts/me/push-subscriptions',
      device('https://push.example.test/a'),
      token,
    );
    expect(first.status).toBe(201);
    const again = await request(
      'POST',
      '/accounts/me/push-subscriptions',
      device('https://push.example.test/a'),
      token,
    );
    expect(await again.json()).toEqual(await first.json());

    const plain = await request('POST', '/accounts/me/push-subscriptions', device('http://push.example.test/a'), token);
    expect(plain.status).toBe(422);
    expect(((await plain.json()) as { error: string }).error).toBe('InvalidPushSubscription');
  });

  it('pushes a new message to the devices of the other side, opening the conversation, and ends a device that is gone', async () => {
    const hostToken = await account('push-host@example.com', ['host']);
    const travellerToken = await account('push-traveller@example.com', ['traveller']);
    await request('POST', '/accounts/me/push-subscriptions', device('https://push.example.test/host-phone'), hostToken);
    const goneFirst = (await (
      await request('POST', '/accounts/me/push-subscriptions', device(GONE), hostToken)
    ).json()) as {
      id: string;
    };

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
    const conversation = (
      await command('POST', '/conversations', { listingId: listing, text: 'Is parking free?' }, travellerToken)
    ).result!.id;

    const push = await until(
      () => pushed.find(each => each.endpoint === 'https://push.example.test/host-phone'),
      'The push to the host',
    );
    expect(sent.some(email => email.to === 'push-host@example.com')).toBe(true);
    expect(push.payload).toEqual({
      title: 'New message',
      body: 'You have a new message on Port Ouvert.',
      url: `https://openstay.example.test/en/messages/#${conversation}`,
      tag: `conversation-${conversation}`,
    });
    expect(JSON.stringify(push.payload)).not.toContain('parking');
    expect(pushed.some(each => each.endpoint === GONE)).toBe(true);

    // The gone device's subscription ended: subscribing it again makes a new one.
    let renewed = goneFirst.id;
    for (let attempt = 0; attempt < 200 && renewed === goneFirst.id; attempt++) {
      await sleep(25);
      const answer = await request('POST', '/accounts/me/push-subscriptions', device(GONE), hostToken);
      renewed = ((await answer.json()) as { id: string }).id;
    }
    expect(renewed).not.toBe(goneFirst.id);
  });

  it('lets an account turn its own device off, and nobody else', async () => {
    const owner = await account('push-owner@example.com', ['traveller']);
    const stranger = await account('push-stranger@example.com', ['traveller']);
    const subscribed = await request(
      'POST',
      '/accounts/me/push-subscriptions',
      device('https://push.example.test/b'),
      owner,
    );
    const { id } = (await subscribed.json()) as { id: string };

    const refused = await command('DELETE', `/accounts/me/push-subscriptions/${id}`, undefined, stranger);
    expect(refused).toMatchObject({ status: 'ERROR', error: 'NotYourPushSubscription' });

    expect(await command('DELETE', `/accounts/me/push-subscriptions/${id}`, undefined, owner)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await command('DELETE', `/accounts/me/push-subscriptions/${id}`, undefined, owner)).toMatchObject({
      status: 'SUCCESS',
    });
  });
});
