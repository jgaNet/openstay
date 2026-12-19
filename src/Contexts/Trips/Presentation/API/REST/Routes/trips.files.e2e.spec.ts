import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Events and places proposed for a stage from DATAtourisme's files (ADR 189), when no API key is configured: here a fake data.gouv.fr,
 * whose dataset names the CSV of Pays de la Loire.
 */
let app: FastifyApplication;
let api: string;
let dataGouv: Server;

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const CORE = 'https://www.datatourisme.fr/ontology/core#';

const CSV = [
  'Nom_du_POI,Categories_de_POI,Latitude,Longitude,Adresse_postale,Code_postal_et_commune,Periodes_regroupees,Covid19_mesures_specifiques,Createur_de_la_donnee,SIT_diffuseur,Date_de_mise_a_jour,Contacts_du_POI,Classements_du_POI,Description,URI_ID_du_POI',
  `Les Rendez-vous de l'Erdre,${CORE}EntertainmentAndEvent|${CORE}Festival,47.22,-1.55,,44000#Nantes,${after(1)}<->${after(2)},,Le Voyage à Nantes,Apidae,2026-12-01,#https://rdv-erdre.example/,,"Jazz au bord de l'eau.",https://data.datatourisme.fr/13/erdre`,
  `Château des ducs,${CORE}PlaceOfInterest|${CORE}CulturalSite|${CORE}Castle,47.216,-1.549,,44000#Nantes,,,Le Voyage à Nantes,Apidae,2026-12-01,#https://chateau.example/,,Un château.,https://data.datatourisme.fr/13/chateau`,
].join('\n');

beforeAll(async () => {
  dataGouv = createServer((req, res) => {
    const base = `http://127.0.0.1:${(dataGouv.address() as AddressInfo).port}`;
    if (req.url === '/api/1/datasets/datatourisme/') {
      res.setHeader('content-type', 'application/json');
      return void res.end(
        JSON.stringify({ resources: [{ title: 'datatourisme-reg-pdl.csv', url: `${base}/pdl.csv` }] }),
      );
    }
    if (req.url === '/pdl.csv') return void res.end(CSV);
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>(resolve => dataGouv.listen(0, '127.0.0.1', resolve));
  app = await createApplication({
    dataTourismeApiKey: '',
    dataTourismeFilesUrl: `http://127.0.0.1:${(dataGouv.address() as AddressInfo).port}/api/1/datasets/datatourisme/`,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await new Promise(resolve => dataGouv.close(resolve));
});

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

describe('Trips: events and places from DATAtourisme’s files', () => {
  it('proposes the events and the places of the region’s file, without hours or pictures', async () => {
    const token = await account(`files-${Date.now()}@example.com`);
    const accepted = await request(
      'POST',
      '/trips',
      {
        name: 'Nantes',
        from: today,
        to: after(3),
        stages: [{ place: { name: 'Nantes', lat: 47.218, lng: -1.554 }, checkIn: today, checkOut: after(3) }],
      },
      token,
    );
    const tripId = (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
    const stageId = (
      (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as { stages: { id: string }[] }
    ).stages[0].id;

    const events = (await (
      await request('GET', `/trips/${tripId}/stages/${stageId}/events`, undefined, token)
    ).json()) as { events: { id: string; kind: string; day: string; url: string; imageUrl: null }[] };
    expect(events.events).toMatchObject([
      { id: 'erdre', kind: 'culture', day: after(1), url: 'https://rdv-erdre.example/', imageUrl: null },
    ]);
    const sights = (await (
      await request('GET', `/trips/${tripId}/stages/${stageId}/sights`, undefined, token)
    ).json()) as { sights: { id: string; hoursKnown: boolean; day: string }[] };
    expect(sights.sights).toMatchObject([{ id: 'chateau', hoursKnown: false, day: today }]);
  });
});
