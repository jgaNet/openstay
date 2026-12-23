import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The legs between stages over HTTP (ADR 229): without a route service the server estimates them as the crow flies and says so;
 * with one (a fake openrouteservice here) it answers what the service measured. Anyone may ask; a journey of the wrong form is 400.
 */
const POINTS = '43.9493,4.8055;43.5297,5.4474;;43.7102,7.262';
let ors: Server;
const asked: unknown[] = [];

beforeAll(async () => {
  ors = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      asked.push({ url: req.url, key: req.headers.authorization, body: JSON.parse(body) });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ distances: [[82345]], durations: [[3961]] }));
    });
  });
  await new Promise<void>(resolve => ors.listen(0, '127.0.0.1', resolve));
});
afterAll(() => new Promise(resolve => ors.close(resolve)));

async function serving(options: Parameters<typeof createApplication>[0], run: (api: string) => Promise<void>) {
  const app: FastifyApplication = await createApplication(options);
  await app.start(0);
  try {
    await run(`${app.address}/${app.apiPrefix}`);
  } finally {
    await app.stop();
  }
}

describe('Trips: the legs between stages', () => {
  it('without a route service, answers every leg estimated as the crow flies, and a leg with a point unknown without figures', async () => {
    await serving({ openRouteServiceApiKey: '' }, async api => {
      const answered = await fetch(`${api}/travel-legs?points=${encodeURIComponent(POINTS)}`);
      expect(answered.status).toBe(200);
      const { legs } = (await answered.json()) as { legs: Record<string, unknown>[] };
      expect(legs).toEqual([
        { distanceKm: 90, minutes: 80, mode: 'driving', source: 'crowFlies', estimated: true },
        { distanceKm: null, minutes: null, mode: 'driving', source: 'crowFlies', estimated: true },
        { distanceKm: null, minutes: null, mode: 'driving', source: 'crowFlies', estimated: true },
      ]);
      const refused = await fetch(`${api}/travel-legs?points=43.9,4.8&mode=driving`);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: 'InvalidLegs' });
    });
  });

  it('with a route service, answers the legs it measured, and still estimates public transport', async () => {
    const url = `http://127.0.0.1:${(ors.address() as AddressInfo).port}`;
    await serving({ openRouteServiceApiKey: 'ors-key', openRouteServiceUrl: url }, async api => {
      const { legs } = (await (await fetch(`${api}/travel-legs?points=43.9493,4.8055;43.5297,5.4474`)).json()) as {
        legs: Record<string, unknown>[];
      };
      expect(legs).toEqual([
        { distanceKm: 82.3, minutes: 67, mode: 'driving', source: 'openrouteservice', estimated: false },
      ]);
      expect(asked).toEqual([expect.objectContaining({ url: '/v2/matrix/driving-car', key: 'ors-key' })]);
      const transit = (await (
        await fetch(`${api}/travel-legs?points=43.9493,4.8055;43.5297,5.4474&mode=transit`)
      ).json()) as { legs: Record<string, unknown>[] };
      expect(transit.legs[0]).toMatchObject({ mode: 'transit', source: 'crowFlies', estimated: true });
    });
  });
});
