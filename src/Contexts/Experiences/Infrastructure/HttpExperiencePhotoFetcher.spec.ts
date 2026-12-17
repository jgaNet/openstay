import { HttpExperiencePhotoFetcher, isPublicAddress } from './HttpExperiencePhotoFetcher';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

type Call = { url: string; init: RequestInit };

/** A fake network: a resolver table and an answer per address; every call recorded. */
function network(hosts: Record<string, string[]>, answers: Record<string, () => Response>) {
  const calls: Call[] = [];
  const fetcher = new HttpExperiencePhotoFetcher({
    fetch: async (input, init) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      const answer = answers[url];
      if (!answer) throw new Error(`ENOTFOUND ${url}`);
      return answer();
    },
    resolve: async hostname => {
      if (!(hostname in hosts)) throw new Error('ENOTFOUND');
      return hosts[hostname];
    },
    maxBytes: 1024,
    timeoutMs: 1000,
  });
  return { calls, fetcher };
}

const typeOf = (error: unknown) => (error as { type: string }).type;
const reasonOf = (error: unknown) => (error as { context: { reason: string } }).context.reason;

describe('HttpExperiencePhotoFetcher (the experience-catalog storm, as Listings’ adapter, ADR 108)', () => {
  it('fetches a public https address, resolved before connecting, and answers the bytes and the name', async () => {
    const { calls, fetcher } = network(
      { 'img.example': ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'] },
      { 'https://img.example/photos/room%201.png': () => new Response(PNG, { status: 200 }) },
    );
    const result = await fetcher.fetch('https://img.example/photos/room%201.png');

    expect(result.isSuccess()).toBe(true);
    expect(result.data).toEqual({ bytes: PNG, name: 'room 1.png' });
    expect(calls[0].init.redirect).toBe('manual');
  });

  it('refuses PhotoUrlNotAllowed for http, a host that resolves to a private, local or link-local address, or an IP literal of one, before connecting', async () => {
    const { calls, fetcher } = network(
      { 'intranet.example': ['93.184.216.34', '10.0.0.5'], 'me.example': ['127.0.0.1'], localhost: ['127.0.0.1'] },
      {},
    );
    for (const address of [
      'http://img.example/a.png',
      'https://intranet.example/a.png',
      'https://me.example/a.png',
      'https://localhost/a.png',
      'https://app.localhost/a.png',
      'https://127.0.0.1/a.png',
      'https://169.254.169.254/latest/meta-data',
      'https://192.168.1.10/a.png',
      'https://[::1]/a.png',
      'https://[fe80::1]/a.png',
      'https://[::ffff:10.0.0.1]/a.png',
      'https://user:secret@img.example/a.png',
      'not an address',
    ]) {
      const result = await fetcher.fetch(address);
      expect([address, typeOf(result.error)]).toEqual([address, 'PhotoUrlNotAllowed']);
    }
    expect(calls).toEqual([]);
  });

  it('follows a redirect to a public host, re-checked, and refuses one to a private host', async () => {
    const { calls, fetcher } = network(
      { 'cdn.example': ['93.184.216.34'], 'img.example': ['93.184.216.35'], 'inside.example': ['172.16.0.9'] },
      {
        'https://img.example/a': () =>
          new Response('', { status: 302, headers: { location: 'https://cdn.example/real/a.png' } }),
        'https://cdn.example/real/a.png': () => new Response(PNG, { status: 200 }),
        'https://img.example/b': () =>
          new Response('', { status: 301, headers: { location: 'https://inside.example/b.png' } }),
        'https://img.example/loop': () =>
          new Response('', { status: 302, headers: { location: 'https://img.example/loop' } }),
      },
    );
    const followed = await fetcher.fetch('https://img.example/a');
    expect(followed.data).toEqual({ bytes: PNG, name: 'a.png' });
    expect(calls.map(call => call.url)).toEqual(['https://img.example/a', 'https://cdn.example/real/a.png']);

    const refused = await fetcher.fetch('https://img.example/b');
    expect(typeOf(refused.error)).toBe('PhotoUrlNotAllowed');
    expect(reasonOf(refused.error)).toMatch(/inside\.example/);

    const loop = await fetcher.fetch('https://img.example/loop');
    expect(typeOf(loop.error)).toBe('PhotoUnreachable');
    expect(reasonOf(loop.error)).toMatch(/redirects/);
  });

  it('refuses PhotoUnreachable for a host that does not resolve, a refusal or a silence, and InvalidPhotoSize for a body past the limit, declared or read, which it stops reading', async () => {
    let served = 0;
    const { fetcher } = network(
      { 'img.example': ['93.184.216.34'] },
      {
        'https://img.example/missing.png': () => new Response('', { status: 404 }),
        'https://img.example/declared-big.png': () =>
          new Response(PNG, { status: 200, headers: { 'content-length': '2048' } }),
        'https://img.example/big.png': () =>
          new Response(
            new ReadableStream<Uint8Array>({
              pull(controller) {
                served += 512;
                controller.enqueue(new Uint8Array(512));
                if (served >= 8192) controller.close();
              },
            }),
            { status: 200 },
          ),
        'https://img.example/slow.png': () => {
          throw new Error('The operation was aborted due to timeout');
        },
      },
    );
    expect(typeOf((await fetcher.fetch('https://nowhere.example/a.png')).error)).toBe('PhotoUnreachable');
    expect(typeOf((await fetcher.fetch('https://img.example/missing.png')).error)).toBe('PhotoUnreachable');
    expect(typeOf((await fetcher.fetch('https://img.example/declared-big.png')).error)).toBe('InvalidPhotoSize');
    expect(typeOf((await fetcher.fetch('https://img.example/slow.png')).error)).toBe('PhotoUnreachable');
    const big = await fetcher.fetch('https://img.example/big.png');
    expect(typeOf(big.error)).toBe('InvalidPhotoSize');
    expect(served).toBeLessThan(8192);
  });

  it('knows a public address from the rest', () => {
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(true);
    for (const blocked of [
      '0.0.0.0',
      '10.1.2.3',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.31.255.255',
      '192.168.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      'fc00::1',
      'fd12::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '64:ff9b::7f00:1',
      'not-an-ip',
    ]) {
      expect([blocked, isPublicAddress(blocked)]).toEqual([blocked, false]);
    }
  });
});
