import { cp, mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { writeIndexablePages } from './writeIndexablePages';
import { INDEXABLE_POLICY } from './indexablePages';

/**
 * The site's indexable pages (ADR 136, the indexable-pages storm), written from a running application's public reads into a copy of
 * the site: a page per listing the search shows and per city, in French and in English, with structured data and a sitemap; none for
 * a listing the search leaves out; nothing private on any of them.
 */
let app: FastifyApplication;
let api: string;
let site: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  site = await mkdtemp(join(tmpdir(), 'akoste-site-'));
  for (const path of ['listing', 'en/listing'])
    await cp(join('web', 'static', path), join(site, path), { recursive: true });
});
afterAll(async () => {
  await app.stop();
  await rm(site, { recursive: true, force: true });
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
    await new Promise(r => setTimeout(r, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

async function host(): Promise<string> {
  const email = `pages-${Date.now()}@example.com`;
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function listing(token: string, title: string, city: string, publish = true): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      { title, city, capacity: 4, nightlyPrice: 9500, cleaningFee: 3000, cancellationPolicy: 'flexible' },
      token,
    )
  ).result!.id;
  if (publish) await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const exists = (path: string) =>
  access(join(site, path)).then(
    () => true,
    () => false,
  );
const page = (path: string) => readFile(join(site, path, 'index.html'), 'utf8');
const structured = (html: string) =>
  JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]) as Record<string, unknown>;

describe('the indexable pages (ADR 136)', () => {
  it('writes a page per listing the search shows and per city, in both languages, and none for the others', async () => {
    const token = await host();
    const shown = await listing(token, 'A cabin by the lagoon', 'Saint-Étienne');
    await command('PUT', `/listings/${shown}/amenities`, { amenities: ['wifi', 'garden'] }, token);
    await command('PUT', `/listings/${shown}/arrival-instructions`, { instructions: 'Key box code 4321' }, token);
    const draft = await listing(token, 'A draft', 'Saint-Étienne', false);
    const unlisted = await listing(token, 'A hidden flat', 'Saint-Étienne');
    await command('PUT', `/listings/${unlisted}/visibility`, { visibility: 'unlisted' }, token);

    const { pages } = await writeIndexablePages(api, site);
    expect(pages).toBeGreaterThanOrEqual(6);

    const fr = await page(`logements/${shown}`);
    const en = await page(`en/homes/${shown}`);
    expect(fr).toContain('<html lang="fr">');
    // A policy that runs the site's own navigation and nothing inline, and reaches nothing (the site is static files: a <meta>,
    // as the site's own pages carry).
    expect(fr).toContain(`<meta http-equiv="Content-Security-Policy" content="${INDEXABLE_POLICY}" />`);
    expect(INDEXABLE_POLICY).toContain("script-src 'self'");
    expect(INDEXABLE_POLICY).toContain("connect-src 'none'");
    // The site's header and footer, as its listing page carries them, with addresses that reach the site from here (ADR 180).
    expect(fr).toContain('<script src="../../nav.js" data-space="traveller"></script>');
    expect(fr).toContain('<header class="bar" data-root="../../">');
    expect(fr).toContain('<footer class="site-foot">');
    expect(fr).toContain('href="../../search/"');
    expect(fr).toContain(`id="other-lang" href="../../en/homes/${shown}/"`);
    expect(en).toContain(`id="other-lang" href="../../../logements/${shown}/"`);
    expect(en).toContain('href="../../../en/search/"');
    expect(fr).toContain('A cabin by the lagoon');
    expect(fr).toContain('Jardin');
    expect(en).toContain('Garden');
    expect(fr).toContain(`hreflang="en" href="https://akoste.exostic.com/en/homes/${shown}/"`);
    expect(fr).not.toContain('4321');
    expect(fr).toContain(`../../listing/#${shown}`);

    const data = structured(fr);
    expect(data).toMatchObject({
      '@type': 'VacationRental',
      identifier: shown,
      name: 'A cabin by the lagoon',
      address: { addressLocality: 'Saint-Étienne' },
      makesOffer: { priceSpecification: { price: 95, priceCurrency: 'EUR' } },
    });

    // Every page points at the site's manifest with a path that reaches it from where it is.
    const manifest = /<link rel="manifest" href="([^"]+)"/.exec(fr)![1];
    expect(resolve(dirname(join('/site', `logements/${shown}/index.html`)), manifest)).toBe(
      '/site/manifest.webmanifest',
    );

    expect(await exists(`logements/${draft}`)).toBe(false);
    expect(await exists(`logements/${unlisted}`)).toBe(false);

    const city = await page('villes/saint-etienne');
    expect(city).toContain(`../../logements/${shown}/`);
    expect(city).not.toContain(unlisted);
    expect(await page('en/cities/saint-etienne')).toContain('Homes in Saint-Étienne');
    expect(await page('villes')).toContain('villes/saint-etienne/');

    const map = await readFile(join(site, 'sitemap-pages.xml'), 'utf8');
    expect(map).toContain(`<loc>https://akoste.exostic.com/logements/${shown}/</loc>`);
    expect(map).toContain(`<loc>https://akoste.exostic.com/en/cities/saint-etienne/</loc>`);
    expect(map).not.toContain(unlisted);
  });

  it('removes the page of a listing that left the search at the next run', async () => {
    const token = await host();
    const id = await listing(token, 'A short-lived flat', 'Nîmes');
    await writeIndexablePages(api, site);
    expect(await exists(`logements/${id}`)).toBe(true);

    await command('PUT', `/listings/${id}/visibility`, { visibility: 'unlisted' }, token);
    await writeIndexablePages(api, site);
    expect(await exists(`logements/${id}`)).toBe(false);
    expect(await exists(`en/homes/${id}`)).toBe(false);
  });
});
