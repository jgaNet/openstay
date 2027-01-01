import webpush from 'web-push';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Trips → Notifications: a member's reminder before a visit told on their devices (the storm visit-reminder-push), the whole server
 * running. A visit in twenty minutes with a reminder thirty minutes before is told at the jobs' next run, once, worded with its title,
 * how soon and its hour; a visit three hours away with a reminder fifteen minutes before is not told yet; nothing is emailed, and the
 * inbox does not list it. The visits have no place: their hour is read on Akoste's own clocks (Europe/Paris).
 */
type Pushed = { endpoint: string; payload: { title: string; body: string; url: string; tag: string } };

const keys = webpush.generateVAPIDKeys();
const pushed: Pushed[] = [];
const mails: string[] = [];
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({
    jobsIntervalSeconds: 1,
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async (mail: { subject?: string }) => void mails.push(mail.subject ?? ''),
    vapidPublicKey: keys.publicKey,
    vapidPrivateKey: keys.privateKey,
    webOrigins: ['https://akoste.example.test'],
    pushSender: async (device, payload) => {
      pushed.push({ endpoint: device.endpoint, payload: JSON.parse(payload) as Pushed['payload'] });
      return 201;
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

type Settled = { status: string; result?: { id: string; ids?: string[] }; error?: string };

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

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** The day and the hour on Paris' clocks, `minutes` from now. */
function parisIn(minutes: number): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(Date.now() + minutes * 60_000));
  const n = (type: string) => parts.find(p => p.type === type)!.value;
  return { day: `${n('year')}-${n('month')}-${n('day')}`, time: `${n('hour')}:${n('minute')}` };
}

const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('Trips → Notifications: a reminder before a visit told on the member’s devices', () => {
  it('tells the reminder whose time has come once, and not the one whose time is still far', async () => {
    const token = await account('reminder-push@example.com');
    const subscribed = await request(
      'POST',
      '/accounts/me/push-subscriptions',
      {
        endpoint: 'https://push.example.test/reminded',
        keys: {
          p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
          auth: 'tBHItJI5svbpez7KI4CCXg',
        },
      },
      token,
    );
    expect(subscribed.status).toBe(201);

    const tripId = (await command('POST', '/trips', { name: 'Nîmes', from: dayOffset(-1), to: dayOffset(2) }, token))
      .result!.id;
    const soon = parisIn(20);
    const later = parisIn(180);
    const added = await command(
      'POST',
      `/trips/${tripId}/visits`,
      {
        visits: [
          { title: 'Arènes de Nîmes', day: soon.day, time: soon.time },
          { title: 'Maison Carrée', day: later.day, time: later.time },
        ],
      },
      token,
    );
    expect(added.status).toBe('SUCCESS');
    const trip = (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as {
      visits: { id: string; title: string }[];
    };
    const arenes = trip.visits.find(v => v.title === 'Arènes de Nîmes')!.id;
    const carree = trip.visits.find(v => v.title === 'Maison Carrée')!.id;

    expect((await command('PUT', `/trips/${tripId}/visits/${arenes}/reminder`, { minutes: 30 }, token)).status).toBe(
      'SUCCESS',
    );
    expect((await command('PUT', `/trips/${tripId}/visits/${carree}/reminder`, { minutes: 15 }, token)).status).toBe(
      'SUCCESS',
    );

    let told: Pushed | undefined;
    for (let attempt = 0; attempt < 600 && !told; attempt++) {
      told = pushed.find(p => p.payload.tag === `visit-reminder-${arenes}`);
      if (!told) await sleep(25);
    }
    expect(told).toBeDefined();
    expect(told!.endpoint).toBe('https://push.example.test/reminded');
    expect(told!.payload.title).toBe('Arènes de Nîmes in 30 min');
    expect(told!.payload.body).toBe(`At ${soon.time}`);
    expect(told!.payload.url).toBe(`https://akoste.example.test/en/today/#${tripId}`);

    // A few more runs of the jobs: told once, and the visit three hours away not yet.
    await sleep(2500);
    expect(pushed.filter(p => p.payload.tag === `visit-reminder-${arenes}`)).toHaveLength(1);
    expect(pushed.filter(p => p.payload.tag === `visit-reminder-${carree}`)).toHaveLength(0);
    expect(mails.filter(subject => subject.includes('Arènes'))).toEqual([]);
    const inbox = (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as {
      notifications: { kind: string }[];
    };
    expect(inbox.notifications.filter(n => n.kind === 'visit-reminder')).toEqual([]);
  });
});
