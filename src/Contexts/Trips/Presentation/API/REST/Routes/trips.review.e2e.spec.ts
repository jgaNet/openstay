import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
/**
 * Each member's review of the trip, and its public link, over HTTP (the storm trip-review): a member reviews it from its last day on,
 * read back on the trip; a member shares it, anyone reads it by its key without signing in and sees nothing private; unshared, the
 * link answers 404.
 */
let app: FastifyApplication;
let api: string;

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createApplication();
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

type Settled = { status: string; error?: string; result?: Record<string, unknown> & { id: string } };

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

type Trip = {
  invitation: string;
  members: { accountId: string }[];
  reviews: { accountId: string; rating: number; comment: string | null; at: string }[];
  share: { key: string } | null;
};
const read = async (tripId: string, token: string) =>
  (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as Trip;

async function tripEnding(lastDay: string, owner: string, friend: string): Promise<string> {
  const created = await command(
    'POST',
    '/trips',
    {
      name: 'Atlantique',
      from: after(-3),
      to: lastDay,
      stages: [{ place: { name: 'La Rochelle', lat: 46.16, lng: -1.15 }, checkIn: after(-3), checkOut: lastDay }],
    },
    owner,
  );
  expect(created.status).toBe('SUCCESS');
  const tripId = created.result!.id;
  const { invitation } = await read(tripId, owner);
  expect((await request('POST', `/trip-invitations/${invitation}/join`, undefined, friend)).status).toBeLessThan(300);
  return tripId;
}

describe('Trips: each member’s review of the trip, and its public link', () => {
  it('keeps each member’s review from the last day on, replaced when said again, and refuses by name', async () => {
    const owner = await account(`review-${Date.now()}@example.com`);
    const friend = await account(`review-friend-${Date.now()}@example.com`);
    const stranger = await account(`review-stranger-${Date.now()}@example.com`);

    const coming = await tripEnding(after(2), owner, friend);
    expect((await command('PUT', `/trips/${coming}/review`, { rating: 5 }, owner)).error).toBe('TripNotOverYet');
    expect((await command('PUT', `/trips/${coming}/share`, undefined, owner)).error).toBe('TripNotOverYet');

    const tripId = await tripEnding(today, owner, friend);
    expect((await read(tripId, owner)).reviews).toEqual([]);

    const reviewed = await command('PUT', `/trips/${tripId}/review`, { rating: 4, comment: '  Superbe côte  ' }, owner);
    expect(reviewed).toMatchObject({ status: 'SUCCESS', result: { id: tripId, rating: 4, comment: 'Superbe côte' } });
    await command('PUT', `/trips/${tripId}/review`, { rating: 3, comment: null }, friend);
    await command('PUT', `/trips/${tripId}/review`, { rating: 5, comment: '' }, owner);

    const trip = await read(tripId, friend);
    const ownerId = trip.members[0].accountId;
    expect(trip.reviews).toHaveLength(2);
    expect(trip.reviews.find(r => r.accountId === ownerId)).toMatchObject({ rating: 5, comment: null });
    expect(trip.reviews.find(r => r.accountId !== ownerId)).toMatchObject({ rating: 3, comment: null });
    expect(trip.share).toBeNull();

    // The values are the domain's to refuse, behind the 202; the shape is the transport's.
    expect((await command('PUT', `/trips/${tripId}/review`, { rating: 7 }, owner)).error).toBe('InvalidTripRating');
    expect((await command('PUT', `/trips/${tripId}/review`, { rating: 2.5 }, owner)).error).toBe('InvalidTripRating');
    expect(
      (await command('PUT', `/trips/${tripId}/review`, { rating: 4, comment: 'x'.repeat(2001) }, owner)).error,
    ).toBe('TripCommentTooLong');
    expect((await request('PUT', `/trips/${tripId}/review`, { comment: 'no stars' }, owner)).status).toBe(400);
    expect((await command('PUT', `/trips/${tripId}/review`, { rating: 4 }, stranger)).error).toBe('NotATripMember');
    expect((await request('PUT', `/trips/${tripId}/review`, { rating: 4 })).status).toBe(401);
  });

  it('shares the trip by a key anyone reads without signing in, showing nothing private, and unshares it', async () => {
    const owner = await account(`share-${Date.now()}@example.com`);
    const friend = await account(`share-friend-${Date.now()}@example.com`);
    const tripId = await tripEnding(today, owner, friend);
    await command(
      'POST',
      `/trips/${tripId}/visits`,
      {
        visits: [
          {
            title: 'Aquarium',
            kind: 'culture',
            day: after(-1),
            time: '10:00',
            place: { name: 'Aquarium de La Rochelle', lat: 46.15, lng: -1.15 },
            note: 'Door code 1234',
            reservation: 'booked',
            reservationRef: 'REF-42',
          },
        ],
      },
      owner,
    );
    await command('PUT', `/trips/${tripId}/review`, { rating: 5, comment: 'Superbe' }, owner);
    await command('PUT', `/trips/${tripId}/review`, { rating: 4 }, friend);

    const shared = await command('PUT', `/trips/${tripId}/share`, undefined, friend);
    expect(shared.status).toBe('SUCCESS');
    const key = shared.result!.key as string;
    expect(key).toEqual(expect.any(String));
    const again = await command('PUT', `/trips/${tripId}/share`, undefined, owner);
    expect(again.result!.key).toBe(key);
    const trip = await read(tripId, owner);
    expect(trip.share).toEqual({ key });

    const page = await request('GET', `/trips/shared/${key}`);
    expect(page.status).toBe(200);
    const body = (await page.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      name: 'Atlantique',
      from: after(-3),
      to: today,
      stages: [{ place: 'La Rochelle', checkIn: after(-3), checkOut: today, nights: 3 }],
      visits: [
        {
          day: after(-1),
          time: '10:00',
          title: 'Aquarium',
          kind: 'culture',
          place: 'Aquarium de La Rochelle',
          done: false,
        },
      ],
      members: 2,
      rating: { average: 4.5, count: 2 },
    });
    expect(Object.keys(body).sort()).toEqual([
      'from',
      'members',
      'name',
      'rating',
      'reviews',
      'stages',
      'to',
      'visits',
    ]);
    expect((body.reviews as { rating: number; comment: string | null }[]).map(r => [r.rating, r.comment])).toEqual([
      [5, 'Superbe'],
      [4, null],
    ]);
    const shown = JSON.stringify(body);
    for (const secret of [
      tripId,
      trip.invitation,
      key,
      ...trip.members.map(m => m.accountId),
      'REF-42',
      'Door code',
      '@example.com',
      '46.16',
    ]) {
      expect(shown).not.toContain(secret);
    }

    expect((await command('DELETE', `/trips/${tripId}/share`, undefined, owner)).status).toBe('SUCCESS');
    expect((await request('GET', `/trips/shared/${key}`)).status).toBe(404);
    expect((await read(tripId, friend)).share).toBeNull();
    expect((await request('GET', '/trips/shared/no-such-key')).status).toBe(404);
  });
});

describe('Accounts → Trips (the storm trip-review)', () => {
  it('finds the account that signed up by its id among the trip’s reviews, and names it on the public link by its passport', async () => {
    const email = `review-named-${Date.now()}@example.com`;
    const registered = await request('POST', '/accounts', {
      email,
      password: 'a-long-password',
      roles: ['traveller'],
    });
    expect(registered.status).toBe(202);
    const signedUp = await settled(((await registered.json()) as { operationId: string }).operationId);
    expect(signedUp.status).toBe('SUCCESS');
    const accountId = signedUp.result as unknown as string;
    const token = (
      (await (await request('POST', '/accounts/login', { email, password: 'a-long-password' })).json()) as {
        token: string;
      }
    ).token;
    const passport = await request(
      'PUT',
      '/accounts/me/passport',
      { firstName: 'Camille', lastName: 'Durand', presentation: '', languages: [], city: 'Nantes' },
      token,
    );
    expect(passport.status).toBeLessThan(300);
    if (passport.status === 202) {
      await settled(((await passport.json()) as { operationId: string }).operationId, token);
    }

    const friend = await account(`review-named-friend-${Date.now()}@example.com`);
    const tripId = await tripEnding(today, token, friend);
    expect((await command('PUT', `/trips/${tripId}/review`, { rating: 5, comment: 'Merci' }, token)).status).toBe(
      'SUCCESS',
    );

    expect((await read(tripId, friend)).reviews).toEqual([
      { accountId, rating: 5, comment: 'Merci', at: expect.any(String) },
    ]);
    const key = (await command('PUT', `/trips/${tripId}/share`, undefined, token)).result!.key as string;
    const page = (await (await request('GET', `/trips/shared/${key}`)).json()) as {
      reviews: { author: string | null }[];
    };
    expect(page.reviews.map(r => r.author)).toEqual(['Camille D.']);
    expect(JSON.stringify(page)).not.toContain('Durand');
    expect(JSON.stringify(page)).not.toContain(accountId);
  });
});
