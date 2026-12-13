import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The calendar address of a listing over HTTP: the host reads and replaces it, anyone with the address reads the calendar
 * file it reads, and nobody else has the address (feature 95).
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string): Promise<{ status: string }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string };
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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Drafts a published listing in Lisbon and returns its id. */
async function publishedListing(token: string): Promise<string> {
  const drafted = await command(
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
    token,
  );
  const id = (drafted as unknown as { result: { id: string } }).result.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

/** The address as a path from the server root, without the API prefix the test client adds. */
const pathOf = (url: string) => url.replace(`/${app.apiPrefix}`, '');

async function linkOf(id: string, token: string): Promise<string> {
  const response = await request('GET', `/listings/${id}/calendar-link`, undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { url: string }).url;
}

describe('The calendar address of a listing', () => {
  it('is made the first time it is read, is the same on every later read, and is at least 32 letters and digits', async () => {
    const host = await account('host-calendar-link-1@example.com', ['host']);
    const id = await publishedListing(host);

    const url = await linkOf(id, host);
    const secret = url.replace(`/${app.apiPrefix}/calendars/`, '').replace('.ics', '');
    expect(url).toMatch(new RegExp(`^/${app.apiPrefix}/calendars/[A-Za-z0-9]{32,}\\.ics$`));
    expect(secret.includes(id)).toBe(false);
    expect(await linkOf(id, host)).toBe(url);
  });

  it('is read only by a signed-in caller, and by someone else answers 404 as if the listing were not there', async () => {
    const host = await account('host-calendar-link-2@example.com', ['host']);
    const stranger = await account('stranger-calendar-link-2@example.com', ['traveller']);
    const id = await publishedListing(host);

    expect((await request('GET', `/listings/${id}/calendar-link`)).status).toBe(401);
    expect((await request('GET', `/listings/${id}/calendar-link`, undefined, stranger)).status).toBe(404);
    expect((await request('GET', `/listings/nope/calendar-link`, undefined, host)).status).toBe(404);
  });

  it('serves the calendar file to anyone with the address, with no sign-in: the blocked nights, and nothing private', async () => {
    const host = await account('host-calendar-link-3@example.com', ['host']);
    const id = await publishedListing(host);
    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2027-03-01', to: '2027-03-03' }, host)).status,
    ).toBe('SUCCESS');

    const response = await fetch(`${api}${pathOf(await linkOf(id, host))}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/calendar');

    const text = await response.text();
    expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Port Ouvert//Calendar//EN\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text).toContain('DTSTART;VALUE=DATE:20270301\r\nDTEND;VALUE=DATE:20270303\r\nSUMMARY:Blocked\r\n');
    expect(text).not.toContain('host-calendar-link-3@example.com');
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('is replaced at once: the new address reads the calendar, and the old one answers 404 at once', async () => {
    const host = await account('host-calendar-link-4@example.com', ['host']);
    const id = await publishedListing(host);
    const before = await linkOf(id, host);

    const rotated = await request('POST', `/listings/${id}/calendar-link/rotate`, undefined, host);
    expect(rotated.status).toBe(200);
    const after = ((await rotated.json()) as { url: string }).url;
    expect(after).not.toBe(before);
    expect(await linkOf(id, host)).toBe(after);

    expect((await fetch(`${api}${pathOf(after)}`)).status).toBe(200);
    expect((await fetch(`${api}${pathOf(before)}`)).status).toBe(404);
  });

  it('is replaced only by the host: a stranger is answered 404, and the address stays', async () => {
    const host = await account('host-calendar-link-5@example.com', ['host']);
    const stranger = await account('stranger-calendar-link-5@example.com', ['traveller']);
    const id = await publishedListing(host);
    const before = await linkOf(id, host);

    expect((await request('POST', `/listings/${id}/calendar-link/rotate`, undefined, stranger)).status).toBe(404);
    expect((await request('POST', `/listings/${id}/calendar-link/rotate`)).status).toBe(401);
    expect(await linkOf(id, host)).toBe(before);
  });

  it('answers 404 for an address that is not a listing’s', async () => {
    expect((await fetch(`${api}/calendars/${'z'.repeat(40)}.ics`)).status).toBe(404);
  });
});
