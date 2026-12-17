import { generateKeyPairSync } from 'node:crypto';

import { importSPKI, jwtVerify } from 'jose';

import { GoogleCloudStoragePhotoFiles } from './GoogleCloudStoragePhotoFiles';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const PUBLIC = publicKey.export({ type: 'spki', format: 'pem' }) as string;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

type Call = { url: string; init: RequestInit };

/** A fake of the network: every call recorded, each answered as the queue says, 200 with a token by default. */
function network(answers: Partial<Record<string, () => Response>> = {}) {
  const calls: Call[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const answer = answers[url.split('?')[0]];
    if (answer) return answer();
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 3600 }), { status: 200 });
    }
    return new Response('', { status: 200 });
  };
  return { calls, fake };
}

function store(
  fake: typeof fetch,
  options: Partial<ConstructorParameters<typeof GoogleCloudStoragePhotoFiles>[0]> = {},
) {
  let now = new Date('2026-11-30T10:00:00.000Z');
  const files = new GoogleCloudStoragePhotoFiles({
    bucket: 'akoste-photos',
    serviceAccountEmail: 'photos@project.iam.gserviceaccount.com',
    serviceAccountKey: PEM.replace(/\n/g, '\\n'),
    fetch: fake,
    now: () => now,
    ...options,
  });
  return { files, advance: (seconds: number) => (now = new Date(now.getTime() + seconds * 1000)) };
}

describe('GoogleCloudStoragePhotoFiles (feature listing-photos, ADR 108)', () => {
  it('signs a JWT for the token, uploads the bytes under the key with their type, and answers the public address', async () => {
    const { calls, fake } = network();
    const { files } = store(fake);

    const put = await files.put('listings/l-1/o-1', { type: 'image/jpeg', bytes: JPEG });
    expect(put.isSuccess()).toBe(true);
    expect(put.data).toEqual({ url: 'https://storage.googleapis.com/akoste-photos/listings/l-1/o-1' });

    const [token, upload] = calls;
    expect(token.url).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(String(token.init.body));
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const { payload, protectedHeader } = await jwtVerify(form.get('assertion')!, await importSPKI(PUBLIC, 'RS256'), {
      issuer: 'photos@project.iam.gserviceaccount.com',
      audience: 'https://oauth2.googleapis.com/token',
      currentDate: new Date('2026-11-30T10:00:00.000Z'),
    });
    expect(protectedHeader.alg).toBe('RS256');
    expect(payload.scope).toBe('https://www.googleapis.com/auth/devstorage.read_write');
    expect(payload.exp! - payload.iat!).toBe(3600);

    expect(upload.url).toBe(
      'https://storage.googleapis.com/upload/storage/v1/b/akoste-photos/o?uploadType=media&name=listings%2Fl-1%2Fo-1',
    );
    expect(upload.init.method).toBe('POST');
    expect(upload.init.headers).toEqual({ authorization: 'Bearer tok-1', 'content-type': 'image/jpeg' });
    expect(upload.init.body).toEqual(JPEG);
  });

  it('uses the token again until shortly before it expires, then signs a new one', async () => {
    const { calls, fake } = network();
    const { files, advance } = store(fake);

    await files.put('k1', { type: 'image/png', bytes: JPEG });
    await files.remove('k1');
    expect(calls.filter(call => call.url.startsWith('https://oauth2'))).toHaveLength(1);
    advance(3600 - 59);
    await files.remove('k1');
    expect(calls.filter(call => call.url.startsWith('https://oauth2'))).toHaveLength(2);
  });

  it('deletes by the encoded key, takes a 404 as done, and refuses any other refusal by name', async () => {
    const answers: Record<string, () => Response> = {};
    const { calls, fake } = network(answers);
    const { files } = store(fake);

    expect((await files.remove('listings/l-1/o-1')).isSuccess()).toBe(true);
    expect(calls[1].url).toBe('https://storage.googleapis.com/storage/v1/b/akoste-photos/o/listings%2Fl-1%2Fo-1');
    expect(calls[1].init.method).toBe('DELETE');

    answers['https://storage.googleapis.com/storage/v1/b/akoste-photos/o/listings%2Fl-1%2Fo-1'] = () =>
      new Response('', { status: 404 });
    expect((await files.remove('listings/l-1/o-1')).isSuccess()).toBe(true);

    answers['https://storage.googleapis.com/storage/v1/b/akoste-photos/o/listings%2Fl-1%2Fo-1'] = () =>
      new Response('', { status: 403 });
    const refused = await files.remove('listings/l-1/o-1');
    expect((refused.error as { type: string }).type).toBe('PhotoStoreUnavailable');
  });

  it('downloads an object by its encoded key with its type, answers null for a 404, and refuses any other refusal by name (ADR 160)', async () => {
    const object = 'https://storage.googleapis.com/storage/v1/b/akoste-photos/o/listings%2Fl-1%2Fo-1';
    const answers: Record<string, () => Response> = {
      [object]: () => new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } }),
    };
    const { calls, fake } = network(answers);
    const { files } = store(fake);

    const read = await files.read('listings/l-1/o-1');
    expect(read.data).toEqual({ type: 'image/jpeg', bytes: JPEG });
    expect(calls[1].url).toBe(`${object}?alt=media`);
    expect(calls[1].init.headers).toEqual({ authorization: 'Bearer tok-1' });

    answers[object] = () => new Response('', { status: 404 });
    expect((await files.read('listings/l-1/o-1')).data).toBeNull();

    answers[object] = () => new Response('', { status: 503 });
    expect(((await files.read('listings/l-1/o-1')).error as { type: string }).type).toBe('PhotoStoreUnavailable');
  });

  it('refuses PhotoStoreUnavailable when the upload or the token fails, and never throws', async () => {
    const { fake } = network({
      'https://storage.googleapis.com/upload/storage/v1/b/akoste-photos/o': () => new Response('', { status: 500 }),
    });
    const { files } = store(fake);
    expect(((await files.put('k', { type: 'image/jpeg', bytes: JPEG })).error as { type: string }).type).toBe(
      'PhotoStoreUnavailable',
    );

    const down = store(
      network({ 'https://oauth2.googleapis.com/token': () => new Response('', { status: 401 }) }).fake,
    );
    const result = await down.files.put('k', { type: 'image/jpeg', bytes: JPEG });
    expect((result.error as { type: string; context: { reason: string } }).type).toBe('PhotoStoreUnavailable');
    expect((result.error as { context: { reason: string } }).context.reason).toMatch(/token endpoint answered 401/);

    const silent = store(async () => {
      throw new Error('ECONNRESET');
    });
    expect(((await silent.files.remove('k')).error as { type: string }).type).toBe('PhotoStoreUnavailable');
  });

  it('serves the objects from another public address when one is given', async () => {
    const { files } = store(network().fake, { publicBaseUrl: 'https://photos.akoste.example/' });
    expect((await files.put('listings/l/o', { type: 'image/webp', bytes: JPEG })).data).toEqual({
      url: 'https://photos.akoste.example/listings/l/o',
    });
  });
});
