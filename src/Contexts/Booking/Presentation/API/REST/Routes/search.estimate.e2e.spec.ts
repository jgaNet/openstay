import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A search within a journey by road on a server with no road service (ADR 178): the minutes are estimated from the distance and the
 * listing's surroundings, each says what to check on the way, and links its way on Google Maps to its surroundings only.
 */
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({ openRouteServiceApiKey: '', transitTimetableUrl: '' });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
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
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

describe('a search within a journey by road, estimated (ADR 178)', () => {
  it('estimates the minutes, slower in the mountains, says what to check and links the surroundings on Google Maps', async () => {
    await settled(
      (
        (await (
          await request('POST', '/accounts', {
            email: 'host.estimate@example.com',
            password: 'a-long-password',
            roles: ['host'],
          })
        ).json()) as { operationId: string }
      ).operationId,
    );
    const token = (
      (await (
        await request('POST', '/accounts/login', { email: 'host.estimate@example.com', password: 'a-long-password' })
      ).json()) as { token: string }
    ).token;
    const placed: Record<string, string> = {};
    for (const [title, latitude, settings] of [
      ['Village', 44.05, []],
      ['Chalet', 44.1, ['mountains']],
      ['Far away', 44.5, []],
    ] as const) {
      const listing = {
        city: 'Estimateville',
        capacity: 4,
        nightlyPrice: 9000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      };
      const id = ((await command('POST', '/listings', { ...listing, title }, token)).result as { id: string }).id;
      await command('PUT', `/listings/${id}/location`, { latitude, longitude: 3 }, token);
      if (settings.length) await command('PUT', `/listings/${id}/settings`, { settings }, token);
      await command('POST', `/listings/${id}/publish`, undefined, token);
      placed[title] = id;
    }

    const found = await request('GET', '/listings?travelFrom=44,3&travelMinutes=60&sort=distance');
    expect(found.status).toBe(200);
    const listings = (await found.json()) as {
      id: string;
      travelMinutes: number;
      travelEstimated: boolean;
      travelAdvice: string[];
      travelDirections: string;
    }[];
    // 5.6 km: five minutes to set off and park, then 7.2 km at 65 km/h; 11 km in the mountains: 18 km at 42 km/h; 56 km: too far.
    expect(listings.map(each => each.id)).toEqual([placed['Village'], placed['Chalet']]);
    const [village, chalet] = listings;
    expect(village.travelMinutes).toBe(12);
    expect(chalet.travelMinutes).toBeGreaterThanOrEqual(30);
    expect(chalet.travelMinutes).toBeLessThanOrEqual(31);
    expect(listings.map(each => [each.travelEstimated, each.travelAdvice])).toEqual([
      [true, []],
      [true, ['Mountains']],
    ]);
    // A home's exact place is the booked traveller's: the way is linked to a point rounded to a hundredth of a degree.
    expect(chalet.travelDirections).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=44.00000,3.00000&destination=44.10,3.00&travelmode=driving',
    );

    const byTrain = await request('GET', '/listings?travelFrom=44,3&travelMinutes=60&travelMode=transit');
    expect(byTrain.status).toBe(400);
    expect(await byTrain.json()).toMatchObject({ error: 'TravelTimesNotConfigured' });
  });
});
