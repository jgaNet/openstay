import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A visit's guide told by Akoste's own voice (ADR 240), the whole server running: a guide saved, the jobs' sweep asks the voice each
 * step's narration, keeps its sound in the photos' store (the local stand-in, served by this server) and the guide answers each step's
 * sound; a step whose narration is revised is told again, its old sound removed from the store; a voice that does not answer leaves
 * the step without one, never an error. The voice is the test's, answering over HTTP as the deployable does: the sound and its length.
 */
const mails: string[] = [];
const voice = { down: false, said: [] as { text: string; language: string }[] };
let voiceServer: Server;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  voiceServer = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      const asked = JSON.parse(body) as { text: string; language: string };
      voice.said.push(asked);
      if (voice.down) {
        res.writeHead(503).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'x-narration-seconds': '12.5' }).end(`mp3:${asked.text}`);
    });
  });
  await new Promise<void>(resolve => voiceServer.listen(0, '127.0.0.1', resolve));
  app = await createApplication({
    dataTourismeApiKey: '',
    dataTourismeFilesUrl: '',
    photosLocal: true,
    voiceUrl: `http://127.0.0.1:${(voiceServer.address() as AddressInfo).port}`,
    jobsIntervalSeconds: 1,
    // A notice service, so that notices are owed: one that sends no email for a guide (ADR 241) is seen sending none.
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async (mail: { subject?: string }) => void mails.push(mail.subject ?? ''),
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  voiceServer.close();
});

const today = new Date().toISOString().slice(0, 10);

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: { id: string; ids?: string[]; version?: number } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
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

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Guide = {
  version: number;
  voicing: boolean;
  steps: {
    id: string;
    title: string;
    history: string;
    narration: string | null;
    sound: { url: string; seconds: number } | null;
  }[];
};

type Notification = { kind: string; title: string; body: string; url: string };

/** The owner's notifications that a guide's voice is ready. */
const guidesVoiced = (token: string) => async () =>
  (
    (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as {
      notifications: Notification[];
    }
  ).notifications.filter(n => n.kind === 'guide-voiced');

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const value = await read();
    if (done(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('It never happened');
}

const fort = (narration: string) => ({
  language: 'fr',
  title: 'Fort Vauban',
  steps: [
    { title: 'L’esplanade', history: 'Le fort domine l’estuaire.', narration: null, sourceIds: ['s1'] },
    { title: 'Le donjon', history: 'Un donjon carré.', narration, sourceIds: ['s1'] },
  ],
  sources: [{ id: 's1', title: 'Le fort Vauban', url: 'https://example.org/fort-vauban', type: 'monument' }],
});

describe('Trips: a visit’s guide told by Akoste’s own voice (ADR 240)', () => {
  it('is told by the voice soon after it is saved, each step its sound; a revised narration is told again', async () => {
    const owner = await account(`guide-voice-${Date.now()}@example.com`);
    const tripId = (await command('POST', '/trips', { name: 'Charente', from: today, to: today }, owner)).result!.id;
    const added = await command(
      'POST',
      `/trips/${tripId}/visits`,
      { visits: [{ title: 'Fort Vauban', day: today, time: '10:00' }] },
      owner,
    );
    const path = `/trips/${tripId}/visits/${added.result!.ids![0]}/guide`;
    const read = async () => (await (await request('GET', path, undefined, owner)).json()) as Guide;

    expect(
      await command('PUT', path, { guide: fort('Levez les yeux… Voyez-vous ?'), expectedVersion: 0 }, owner),
    ).toMatchObject({ status: 'SUCCESS' });
    // Saved, its steps are told by the device until their sounds are there.
    const first = await read();
    expect(first.steps.map(s => s.sound)).toEqual([null, null]);
    expect(first.voicing).toBe(true);

    const told = await until(read, guide => guide.steps.every(s => s.sound));
    expect(told.steps.map(s => s.sound!.seconds)).toEqual([12.5, 12.5]);
    expect(told.voicing).toBe(false);
    // Who saved it is told once, in the inbox, where the guide plays (ADR 241).
    const voiced = await until(guidesVoiced(owner), notices => notices.length === 1);
    // The account reads in English, the language it signed up in.
    expect(voiced[0]).toMatchObject({ title: 'The guide’s voice is ready', url: `/en/today/#${tripId}` });
    expect(voiced[0].body).toContain('Fort Vauban');
    expect(mails.filter(subject => subject.includes('guide'))).toEqual([]);
    // Said as the player says it: the title on its own line, then the narration, or the history without one.
    expect(voice.said.slice(0, 2)).toEqual([
      { text: 'L’esplanade.\nLe fort domine l’estuaire.', language: 'fr' },
      { text: 'Le donjon.\nLevez les yeux… Voyez-vous ?', language: 'fr' },
    ]);
    // The sound is the one the voice said, at the address the store answered.
    const sound = await fetch(told.steps[1].sound!.url);
    expect(sound.status).toBe(200);
    expect(await sound.text()).toBe('mp3:Le donjon.\nLevez les yeux… Voyez-vous ?');

    // The donjon's narration revised: it owes a sound again, the esplanade keeps its own, and the old one leaves the store.
    const revised = fort('Regardez en haut.');
    const steps = told.steps.map((s, i) => ({ ...revised.steps[i], id: s.id }));
    expect(
      await command('PUT', path, { guide: { ...revised, steps }, expectedVersion: told.version }, owner),
    ).toMatchObject({ status: 'SUCCESS' });
    const again = await until(read, guide =>
      Boolean(guide.steps[1].sound && guide.steps[1].sound.url !== told.steps[1].sound!.url),
    );
    expect(again.steps[0].sound!.url).toBe(told.steps[0].sound!.url);
    expect(voice.said.at(-1)).toEqual({ text: 'Le donjon.\nRegardez en haut.', language: 'fr' });
    await until(
      async () => (await fetch(told.steps[1].sound!.url)).status,
      status => status === 404,
    );
    // The revision is told too, once: two notices in all.
    await until(guidesVoiced(owner), notices => notices.length === 2);
  });

  it('leaves a step without a sound while the voice does not answer, and never answers an error for it', async () => {
    voice.down = true;
    try {
      const owner = await account(`guide-voice-down-${Date.now()}@example.com`);
      const tripId = (await command('POST', '/trips', { name: 'Ré', from: today, to: today }, owner)).result!.id;
      const added = await command(
        'POST',
        `/trips/${tripId}/visits`,
        { visits: [{ title: 'Phare des Baleines', day: today, time: '10:00' }] },
        owner,
      );
      const path = `/trips/${tripId}/visits/${added.result!.ids![0]}/guide`;
      await command('PUT', path, { guide: fort('Le phare.'), expectedVersion: 0 }, owner);
      const asked = voice.said.length;
      await until(
        async () => voice.said.length,
        count => count > asked,
      );
      const answer = await request('GET', path, undefined, owner);
      expect(answer.status).toBe(200);
      expect(((await answer.json()) as Guide).steps.map(s => s.sound)).toEqual([null, null]);
    } finally {
      voice.down = false;
    }
  });
});
