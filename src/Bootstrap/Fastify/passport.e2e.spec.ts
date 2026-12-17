import { Client } from 'pg';
import sharp from 'sharp';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * A traveller's passport (ADR 145), through the API alone: described and shown element by element by its traveller, read by the
 * hosts they asked to stay with and refused to anyone else, its photo normalised and served to them only, reported by a host and
 * removed when Moderation upholds the report, its stamps derived from the stays completed, and erased with the account.
 */
const ADMIN = 'passport-admin@example.com';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({ databaseUrl, clockOffsetDays, paymentTtlSeconds: YEAR_SECONDS, adminEmails: ADMIN });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
});
afterEach(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string; url?: string }; error?: string };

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

async function upload(bytes: Uint8Array, token: string): Promise<Settled> {
  const accepted = await fetch(`${api}/accounts/me/passport/photo`, {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
    body: Buffer.from(bytes),
  });
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

const day = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function listing(token: string, city = 'Lisbon'): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      { title: 'A place', city, capacity: 2, nightlyPrice: 10000, cleaningFee: 0, cancellationPolicy: 'flexible' },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

async function until(check: () => Promise<boolean>, message = 'never happened'): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(message);
}

/** A JPEG of `width` × `height` pixels carrying EXIF metadata, as a phone's camera writes one. */
function photo(width = 1200, height = 900): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 15, g: 118, b: 110 } } })
    .withMetadata({ exif: { IFD0: { Make: 'A phone', Model: 'With GPS' } } })
    .jpeg()
    .toBuffer();
}

const DESCRIPTION = {
  firstName: '  Camille ',
  lastName: 'durand',
  presentation: 'Calm traveller, I love old towns.',
  languages: ['Français', 'English', 'français'],
  city: 'Lyon',
};

describe('A traveller passport (ADR 145)', () => {
  it('is described and shown element by element, read by the host asked, refused to anyone else', async () => {
    await start(0);
    const host = await account('passport-host-1@example.com', ['host']);
    const traveller = await account('passport-traveller-1@example.com', ['traveller']);
    const stranger = await account('passport-stranger-1@example.com', ['host']);

    const empty = (await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json()) as {
      opened: boolean;
    };
    expect(empty).toMatchObject({
      accountId: traveller.id,
      opened: false,
      shown: [],
      // No welcome stamp until the email is verified.
      welcome: null,
      stamps: [],
      since: null,
    });
    expect((await request('GET', '/accounts/me/passport')).status).toBe(401);

    expect((await command('PUT', '/accounts/me/passport', DESCRIPTION, traveller.token)).status).toBe('SUCCESS');
    const tooLong = await command(
      'PUT',
      '/accounts/me/passport',
      { ...DESCRIPTION, presentation: 'x'.repeat(501) },
      traveller.token,
    );
    expect(tooLong.error).toBe('PassportPresentationTooLong');
    expect((await request('PUT', '/accounts/me/passport', { firstName: 'A' }, traveller.token)).status).toBe(400);

    const unknown = await command(
      'PUT',
      '/accounts/me/passport/visibility',
      { shown: { passportNumber: true } },
      traveller.token,
    );
    expect(unknown.error).toBe('UnknownPassportElement');
    expect(
      (
        await command(
          'PUT',
          '/accounts/me/passport/visibility',
          { shown: { presentation: true, languages: true } },
          traveller.token,
        )
      ).status,
    ).toBe('SUCCESS');

    const mine = await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json();
    expect(mine).toMatchObject({
      opened: true,
      firstName: 'Camille',
      lastName: 'durand',
      languages: ['Français', 'English'],
      city: 'Lyon',
      shown: ['presentation', 'languages'],
      visas: { emailVerified: false, twoFactor: false },
    });

    // Nobody but the traveller reads it before they ask a host.
    expect((await request('GET', `/accounts/${traveller.id}/passport`, undefined, host.token)).status).toBe(403);

    await book(traveller.token, await listing(host.token), day(5), day(7));
    const read = await request('GET', `/accounts/${traveller.id}/passport`, undefined, host.token);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({
      accountId: traveller.id,
      name: 'Camille D.',
      visas: { emailVerified: false, twoFactor: false },
      welcome: null,
      presentation: 'Calm traveller, I love old towns.',
      languages: ['Français', 'English'],
    });

    const refused = await request('GET', `/accounts/${traveller.id}/passport`, undefined, stranger.token);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'PassportNotShared' });
    expect((await request('GET', `/accounts/${traveller.id}/passport`)).status).toBe(401);
  });

  it('gives a verified account made before the welcome stamp its stamp at the next start, dated that day, and keeps it after', async () => {
    await start(0);
    const traveller = await account('passport-welcome-1@example.com', ['traveller']);
    await app.stop();
    // As an account whose email was verified before the stamp existed: verified, and no stamp stored.
    const database = new Client({ connectionString: databaseUrl });
    await database.connect();
    await database.query('UPDATE accounts.accounts SET email_verified = 1, welcomed_on = NULL WHERE id = $1', [
      traveller.id,
    ]);
    await database.end();

    await start(3);
    const welcomed = async () =>
      (
        (await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json()) as {
          welcome: unknown;
        }
      ).welcome;
    expect(await welcomed()).toEqual({ on: day(3) });

    await app.stop();
    await start(10);
    expect(await welcomed()).toEqual({ on: day(3) });
  });

  it('keeps a photo normalised, served only to whom the passport shows it, and replaces it', async () => {
    await start(0);
    const host = await account('passport-host-2@example.com', ['host']);
    const traveller = await account('passport-traveller-2@example.com', ['traveller']);
    const stranger = await account('passport-stranger-2@example.com', ['traveller']);
    await book(traveller.token, await listing(host.token), day(5), day(7));

    expect((await upload(new TextEncoder().encode('not an image'), traveller.token)).error).toBe(
      'PassportPhotoRefused',
    );
    const set = await upload(await photo(), traveller.token);
    expect(set.status).toBe('SUCCESS');
    const { id, url } = set.result as { id: string; url: string };
    expect(url).toBe(`/accounts/passport-photos/${id}`);

    const own = await fetch(`${api}${url}`, { headers: { authorization: `Bearer ${traveller.token}` } });
    expect(own.status).toBe(200);
    expect(own.headers.get('content-type')).toBe('image/jpeg');
    const kept = await sharp(Buffer.from(await own.arrayBuffer())).metadata();
    expect(Math.max(kept.width!, kept.height!)).toBe(480);
    expect(kept.exif).toBeUndefined();

    // Hidden until shown: the host the traveller asked is refused it, and reads it once it is shown.
    const asHost = () => fetch(`${api}${url}`, { headers: { authorization: `Bearer ${host.token}` } });
    expect((await asHost()).status).toBe(403);
    await command('PUT', '/accounts/me/passport/visibility', { shown: { photo: true } }, traveller.token);
    expect((await asHost()).status).toBe(200);
    const read = (await (await request('GET', `/accounts/${traveller.id}/passport`, undefined, host.token)).json()) as {
      photo: { id: string };
    };
    expect(read.photo).toEqual({ id, url });
    const byStranger = await fetch(`${api}${url}`, { headers: { authorization: `Bearer ${stranger.token}` } });
    expect(byStranger.status).toBe(403);

    // A new photo is a new address; the one it replaced is no longer read.
    const replaced = (await upload(await photo(300, 400), traveller.token)).result as { id: string };
    expect(replaced.id).not.toBe(id);
    expect((await asHost()).status).toBe(404);

    expect((await command('POST', '/accounts/me/passport/photo/remove', undefined, traveller.token)).status).toBe(
      'SUCCESS',
    );
    expect((await command('POST', '/accounts/me/passport/photo/remove', undefined, traveller.token)).error).toBe(
      'NoPassportPhoto',
    );
  });

  it('keeps travel preferences private, naming only settings Listings has and a currency Akoste prices in', async () => {
    await start(0);
    const host = await account('passport-host-3@example.com', ['host']);
    const traveller = await account('passport-traveller-3@example.com', ['traveller']);
    await book(traveller.token, await listing(host.token), day(5), day(7));
    const preferences = { adults: 2, children: 1, pet: true, settings: [], currency: 'EUR' };

    expect((await command('PUT', '/accounts/me/passport/preferences', preferences, traveller.token)).status).toBe(
      'SUCCESS',
    );
    expect(
      (await command('PUT', '/accounts/me/passport/preferences', { ...preferences, adults: 0 }, traveller.token)).error,
    ).toBe('InvalidTravelGuests');
    expect(
      (
        await command(
          'PUT',
          '/accounts/me/passport/preferences',
          { ...preferences, settings: ['a-setting-nobody-has'] },
          traveller.token,
        )
      ).error,
    ).toBe('UnknownPreferredSetting');
    expect(
      (await command('PUT', '/accounts/me/passport/preferences', { ...preferences, currency: 'XYZ' }, traveller.token))
        .error,
    ).toBe('InvalidCurrency');

    const mine = (await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json()) as {
      preferences: unknown;
    };
    expect(mine.preferences).toEqual(preferences);
    const asHost = (await (
      await request('GET', `/accounts/${traveller.id}/passport`, undefined, host.token)
    ).json()) as Record<string, unknown>;
    expect(asHost).not.toHaveProperty('preferences');

    const exported = (await (await request('GET', '/accounts/me/export', undefined, traveller.token)).json()) as {
      passport: { preferences: unknown };
    };
    expect(exported.passport.preferences).toEqual(preferences);
  });

  it('stamps a completed stay with the city of its listing, and dates the traveller from the first', async () => {
    await start(0);
    const host = await account('passport-host-4@example.com', ['host']);
    const traveller = await account('passport-traveller-4@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token, 'Porto'), day(1), day(3));
    await app.stop();

    await start(5);
    const mine = (await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json()) as {
      stamps: unknown[];
      since: string;
    };
    expect(mine.stamps).toEqual([
      { bookingId, city: 'Porto', country: 'FR', month: day(3).slice(0, 7), appreciation: null },
    ]);
    expect(mine.since).toBe(day(3).slice(0, 7));

    // Shown to the host only once the traveller shows them.
    const before = (await (
      await request('GET', `/accounts/${traveller.id}/passport`, undefined, host.token)
    ).json()) as Record<string, unknown>;
    expect(before).not.toHaveProperty('stamps');
    await command('PUT', '/accounts/me/passport/visibility', { shown: { stamps: true, since: true } }, traveller.token);
    expect(
      await (await request('GET', `/accounts/${traveller.id}/passport`, undefined, host.token)).json(),
    ).toMatchObject({ stamps: mine.stamps, since: mine.since });
  });

  it('is erased with the account that closes, its photo with it', async () => {
    await start(0);
    const traveller = await account('passport-traveller-5@example.com', ['traveller']);
    await command('PUT', '/accounts/me/passport', DESCRIPTION, traveller.token);
    const { url } = (await upload(await photo(), traveller.token)).result as { url: string };
    const admin = await account(ADMIN, ['traveller']);
    const asAdmin = () => fetch(`${api}${url}`, { headers: { authorization: `Bearer ${admin.token}` } });
    expect((await asAdmin()).status).toBe(200);

    expect((await request('POST', '/accounts/me/close', {}, traveller.token)).status).toBe(200);
    await until(async () => (await asAdmin()).status === 404, 'the photo was not erased');
    expect((await request('GET', `/accounts/${traveller.id}/passport`, undefined, admin.token)).status).toBe(404);
  });
});

describe('Accounts → Moderation', () => {
  it('opens the report a host made on the photo, under the id the report command answered', async () => {
    await start(0);
    const host = await account('passport-moderation-host-1@example.com', ['host']);
    const traveller = await account('passport-moderation-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    await book(traveller.token, await listing(host.token), day(5), day(7));
    await upload(await photo(), traveller.token);

    // A photo the host is not shown cannot be reported.
    const hidden = await command(
      'POST',
      `/accounts/${traveller.id}/passport/photo/report`,
      { reason: 'Not a person' },
      host.token,
    );
    expect(hidden.error).toBe('NoPassportPhoto');
    await command('PUT', '/accounts/me/passport/visibility', { shown: { photo: true } }, traveller.token);

    const reported = await command(
      'POST',
      `/accounts/${traveller.id}/passport/photo/report`,
      { reason: 'Not a person' },
      host.token,
    );
    expect(reported.status).toBe('SUCCESS');
    const reportId = reported.result!.id;
    const again = await command(
      'POST',
      `/accounts/${traveller.id}/passport/photo/report`,
      { reason: 'Still not' },
      host.token,
    );
    expect(again.error).toBe('AlreadyReported');

    await until(
      async () => (await request('GET', `/admin/reports/${reportId}`, undefined, admin.token)).status === 200,
    );
    expect(await (await request('GET', `/admin/reports/${reportId}`, undefined, admin.token)).json()).toMatchObject({
      id: reportId,
      kind: 'passport-photo',
    });
  });
});

describe('Moderation → Accounts', () => {
  it('removes the photo of the report upheld by its id, and keeps the passport', async () => {
    await start(0);
    const host = await account('passport-moderation-host-2@example.com', ['host']);
    const traveller = await account('passport-moderation-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    await book(traveller.token, await listing(host.token), day(5), day(7));
    await command('PUT', '/accounts/me/passport', DESCRIPTION, traveller.token);
    const { url } = (await upload(await photo(), traveller.token)).result as { url: string };
    await command('PUT', '/accounts/me/passport/visibility', { shown: { photo: true } }, traveller.token);

    const reportId = (
      await command('POST', `/accounts/${traveller.id}/passport/photo/report`, { reason: 'Offensive' }, host.token)
    ).result!.id;
    await until(
      async () =>
        (await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Not a portrait' }, admin.token)).status ===
        200,
      'the report was never upheld',
    );
    // Moderation names the subject upheld by its kind, which Accounts reads among the others (a listing, an experience…).
    expect(await (await request('GET', `/admin/reports/${reportId}`, undefined, admin.token)).json()).toMatchObject({
      id: reportId,
      kind: 'passport-photo',
      status: 'upheld',
    });

    await until(async () => {
      const mine = (await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json()) as {
        photo: unknown;
      };
      return mine.photo === null;
    }, 'the photo was not removed');
    const mine = await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json();
    expect(mine).toMatchObject({ firstName: 'Camille', shown: ['photo'] });
    expect((await fetch(`${api}${url}`, { headers: { authorization: `Bearer ${traveller.token}` } })).status).toBe(404);
  });
});

describe('Reviews → Accounts', () => {
  it('stamps the stay with the appreciation its host gave, once the reviews of the stay are published', async () => {
    await start(0);
    const host = await account('appreciation-host@example.com', ['host']);
    const traveller = await account('appreciation-traveller@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token, 'Annecy'), day(1), day(3));
    await app.stop();

    await start(5);
    const stamp = async () =>
      (
        (await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json()) as {
          stamps: { bookingId: string; appreciation: string | null }[];
        }
      ).stamps.find(each => each.bookingId === bookingId);
    const COMMENT = 'A lovely guest who left the house as they found it.';

    const refused = await command(
      'POST',
      `/bookings/${bookingId}/guest-review`,
      { rating: 5, comment: COMMENT, appreciation: 'rude' },
      host.token,
    );
    expect(refused).toMatchObject({ status: 'ERROR', error: 'UnknownAppreciation' });

    const reviewed = await command(
      'POST',
      `/bookings/${bookingId}/guest-review`,
      { rating: 5, comment: COMMENT, appreciation: 'bon-vivant' },
      host.token,
    );
    expect(reviewed.status).toBe('SUCCESS');
    // Written, not yet published: the traveller has not reviewed and the window is open.
    expect(await stamp()).toMatchObject({ appreciation: null });

    const stayed = await command(
      'POST',
      `/bookings/${bookingId}/review`,
      { cleanliness: 5, accuracy: 5, communication: 5, comment: 'A calm and bright flat, as described.' },
      traveller.token,
    );
    expect(stayed.status).toBe('SUCCESS');
    expect(await stamp()).toMatchObject({ bookingId, appreciation: 'bon-vivant' });
    const guestReviews = (await (
      await request('GET', `/accounts/${traveller.id}/guest-reviews`, undefined, host.token)
    ).json()) as { id: string; appreciation: string | null }[];
    expect(guestReviews).toEqual([expect.objectContaining({ id: reviewed.result!.id, appreciation: 'bon-vivant' })]);
  });
});
