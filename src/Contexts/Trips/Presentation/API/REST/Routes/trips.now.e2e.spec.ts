import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A trip now over HTTP (ADR 188, storm trips): the day, tonight's stage, the day's visits, what is left to settle, and the weather where
 * the trip is from the forecast configured — here a fake Open-Meteo, which answers at UTC so that the place's day is Akoste's.
 */
let app: FastifyApplication;
let api: string;
let forecast: Server;
const asked: URLSearchParams[] = [];

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  forecast = createServer((req, res) => {
    asked.push(new URL(req.url ?? '/', 'http://forecast').searchParams);
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        timezone: 'Europe/London',
        utc_offset_seconds: 0,
        daily: {
          time: [today, after(1)],
          weather_code: [61, 0],
          temperature_2m_min: [4.2, 1],
          temperature_2m_max: [9.8, 7.5],
          precipitation_probability_max: [80, 5],
          wind_speed_10m_max: [22, 10],
          sunrise: [`${today}T08:05`, `${after(1)}T08:06`],
          sunset: [`${today}T16:02`, `${after(1)}T16:03`],
        },
        hourly: {
          time: Array.from(
            { length: 48 },
            (_, h) => `${h < 24 ? today : after(1)}T${String(h % 24).padStart(2, '0')}:00`,
          ),
          weather_code: Array.from({ length: 48 }, () => 63),
          temperature_2m: Array.from({ length: 48 }, () => 7),
          precipitation_probability: Array.from({ length: 48 }, () => 90),
        },
      }),
    );
  });
  await new Promise<void>(resolve => forecast.listen(0, '127.0.0.1', resolve));
  app = await createApplication({
    weatherForecastUrl: `http://127.0.0.1:${(forecast.address() as AddressInfo).port}/v1/forecast`,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await new Promise(resolve => forecast.close(resolve));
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

async function command(method: string, path: string, body: unknown, token: string) {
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

describe('Trips: a trip now', () => {
  it('answers the weather of each next stage at its own place, on its own days', async () => {
    const token = await account(`now-ahead-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Two lakes',
        from: today,
        to: after(3),
        stages: [
          { place: { name: 'Keswick', lat: 54.6, lng: -3.13 }, checkIn: today, checkOut: after(1) },
          { place: { name: 'Ambleside', lat: 54.43, lng: -2.96 }, checkIn: after(1), checkOut: after(3) },
        ],
      },
      token,
    );
    expect(created.status).toBe('SUCCESS');
    const now = (await (await request('GET', `/trips/${created.result!.id}/now`, undefined, token)).json()) as {
      weather: { place: string; stages: { stageId: string; place: string; days: { day: string; sky: string }[] }[] };
    };
    // Today's weather is where the trip sleeps tonight; tomorrow's stage has its own, at Ambleside, from its arrival on.
    expect(now.weather.place).toBe('Keswick');
    expect(now.weather.stages).toEqual([
      {
        stageId: expect.any(String),
        place: 'Ambleside',
        days: [expect.objectContaining({ day: after(1), sky: 'clear' })],
      },
    ]);
    expect(asked.some(q => q.get('latitude') === '54.4300')).toBe(true);
  });

  it('answers the day, tonight’s stage, the day’s visits, the weather where it is and what is left to settle', async () => {
    const token = await account(`now-${Date.now()}@example.com`);
    const stranger = await account(`now-stranger-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Lakes',
        from: today,
        to: after(3),
        stages: [{ place: { name: 'Keswick', lat: 54.6, lng: -3.13 }, checkIn: today, checkOut: after(2) }],
      },
      token,
    );
    expect(created.status).toBe('SUCCESS');
    const tripId = created.result!.id;
    await command(
      'POST',
      `/trips/${tripId}/visits`,
      {
        visits: [
          { title: 'Pencil museum', kind: 'culture', day: today, time: '14:00', reservation: 'needed' },
          { title: 'Boat', day: after(1) },
        ],
      },
      token,
    );

    expect((await request('GET', `/trips/${tripId}/now`)).status).toBe(401);
    expect((await request('GET', `/trips/${tripId}/now`, undefined, stranger)).status).toBe(403);
    const answered = await request('GET', `/trips/${tripId}/now`, undefined, token);
    expect(answered.status).toBe(200);
    const now = (await answered.json()) as Record<string, unknown> & {
      stage: { place: { name: string } };
      visits: { title: string }[];
      problems: { kind: string; day: string }[];
      weather: { place: string; days: { day: string; sky: string }[]; hours: unknown[] };
    };
    expect(now).toMatchObject({
      trip: { id: tripId, name: 'Lakes', from: today, to: after(3) },
      today,
      timeZone: 'Europe/London',
      phase: 'during',
      nextStage: null,
      leaving: null,
      weatherMissing: null,
    });
    expect(now.localTime).toMatch(/^\d{2}:\d{2}$/);
    expect(now.stage.place.name).toBe('Keswick');
    expect(now.visits.map(v => v.title)).toEqual(['Pencil museum']);
    expect(now.weather.place).toBe('Keswick');
    expect(now.weather.days).toEqual([
      { day: today, sky: 'rain', minC: 4.2, maxC: 9.8, rainChance: 80, windKmh: 22, sunrise: '08:05', sunset: '16:02' },
      {
        day: after(1),
        sky: 'clear',
        minC: 1,
        maxC: 7.5,
        rainChance: 5,
        windKmh: 10,
        sunrise: '08:06',
        sunset: '16:03',
      },
    ]);
    expect(now.weather.hours.length).toBeGreaterThan(0);
    expect(now.weather.hours.length).toBeLessThanOrEqual(12);
    // The nights after the stage have nowhere to sleep; the stage itself was booked nowhere; the museum is still to book.
    expect(now.problems.map(p => [p.kind, p.day])).toEqual([
      ['stageNotBooked', today],
      ['visitToBook', today],
      ['nightsWithoutStage', after(2)],
    ]);
    expect(asked.at(-1)).toMatchObject(expect.any(URLSearchParams));
    expect(asked.at(-1)!.get('latitude')).toBe('54.6000');
    expect(asked.at(-1)!.get('timezone')).toBe('auto');
    expect(asked.at(-1)!.get('daily')).toContain('sunrise,sunset');

    // Booked elsewhere, the stage is no longer a problem; a trip with no point is answered without the weather, naming why.
    const stageId = (
      (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as { stages: { id: string }[] }
    ).stages[0].id;
    await command('PATCH', `/trips/${tripId}/stages/${stageId}`, { bookedElsewhere: { name: 'Inn' } }, token);
    await command('PATCH', `/trips/${tripId}/stages/${stageId}`, { place: { name: 'Keswick' } }, token);
    const later = (await (await request('GET', `/trips/${tripId}/now`, undefined, token)).json()) as {
      problems: { kind: string }[];
      weather: unknown;
      weatherMissing: string;
      localTime: unknown;
    };
    expect(later.problems.map(p => p.kind)).toEqual(['visitToBook', 'nightsWithoutStage']);
    expect(later).toMatchObject({ weather: null, weatherMissing: 'PlaceNotLocated', localTime: null });

    // A visit's guide, step by step with its sources: read with the trip and with the day's visits; unsourced, refused by name.
    const museum = (
      (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as {
        visits: { id: string; title: string }[];
      }
    ).visits.find(v => v.title === 'Pencil museum')!;
    const visitGuide = {
      steps: [{ title: 'The giant pencil', text: 'Eight metres long.' }],
      sources: [{ title: 'Museum', url: 'https://www.pencilmuseum.co.uk/' }],
    };
    expect(await command('PATCH', `/trips/${tripId}/visits/${museum.id}`, { guide: visitGuide }, token)).toMatchObject({
      status: 'SUCCESS',
    });
    const withGuide = (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as {
      visits: { id: string; guide: unknown }[];
    };
    expect(withGuide.visits.find(v => v.id === museum.id)!.guide).toEqual(visitGuide);
    const day = (await (await request('GET', `/trips/${tripId}/now`, undefined, token)).json()) as {
      visits: { id: string; guide: unknown }[];
    };
    expect(day.visits.find(v => v.id === museum.id)!.guide).toEqual(visitGuide);
    expect(
      await command('PATCH', `/trips/${tripId}/visits/${museum.id}`, { guide: { ...visitGuide, sources: [] } }, token),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidVisit' });

    // What is worth knowing there: written on the stage, read with the trip and with tonight's stage; too long, refused by name.
    expect(
      await command(
        'PATCH',
        `/trips/${tripId}/stages/${stageId}`,
        { guide: ' Derwentwater at dawn.\nPencil museum. ' },
        token,
      ),
    ).toMatchObject({ status: 'SUCCESS' });
    const read = (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as {
      stages: { id: string; guide: string | null }[];
    };
    expect(read.stages[0]).toMatchObject({ id: stageId, guide: 'Derwentwater at dawn.\nPencil museum.' });
    const tonight = (await (await request('GET', `/trips/${tripId}/now`, undefined, token)).json()) as {
      stage: { guide: string | null };
    };
    expect(tonight.stage.guide).toBe('Derwentwater at dawn.\nPencil museum.');
    expect(
      await command('PATCH', `/trips/${tripId}/stages/${stageId}`, { guide: 'x'.repeat(8001) }, token),
    ).toMatchObject({
      status: 'ERROR',
      error: 'InvalidStage',
    });
    expect(await command('PATCH', `/trips/${tripId}/stages/${stageId}`, { guide: null }, token)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(
      ((await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as { stages: { guide: unknown }[] })
        .stages[0].guide,
    ).toBeNull();
  });
});
