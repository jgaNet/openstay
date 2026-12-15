import { createServer, Server, Socket } from 'node:net';
import { AddressInfo } from 'node:net';

import { GuardedFetch, HostResolver, NOT_ALLOWED, pinnedLookup } from './GuardedFetch';

/**
 * The one fetch of an address a person gave (ADR 157): checked before connecting, at the connection (DNS rebinding), on every
 * redirect; its body capped while it streams; its refusals named without what is behind the address.
 */
type Call = { url: string; init: RequestInit };

function network(hosts: Record<string, string[]>, answers: Record<string, () => Response>, maxBytes = 1024) {
  const calls: Call[] = [];
  const guarded = new GuardedFetch({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      const answer = answers[url];
      if (!answer) throw new TypeError('fetch failed', { cause: new Error(`connect ECONNREFUSED 93.184.216.34:443`) });
      return answer();
    }) as typeof fetch,
    resolve: async hostname => {
      if (!(hostname in hosts)) throw new Error('ENOTFOUND');
      return hosts[hostname];
    },
    maxBytes,
    timeoutMs: 1000,
  });
  return { calls, guarded };
}

type Looked = { error: NodeJS.ErrnoException | null; address: unknown; family?: number };
const lookup = (resolve: HostResolver, options: { all?: boolean; family?: number }) =>
  new Promise<Looked>(done =>
    pinnedLookup(resolve)(
      'host.example',
      options as never,
      ((error: NodeJS.ErrnoException | null, address: unknown, family?: number) =>
        done({ error, address, family })) as never,
    ),
  );

describe('pinnedLookup', () => {
  it('connects to an address it checked, one or all, of the family asked', async () => {
    const resolve: HostResolver = async () => ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'];
    expect(await lookup(resolve, {})).toEqual({ error: null, address: '93.184.216.34', family: 4 });
    expect(await lookup(resolve, { family: 6 })).toEqual({
      error: null,
      address: '2606:2800:220:1:248:1893:25c8:1946',
      family: 6,
    });
    expect((await lookup(resolve, { all: true })).address).toEqual([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);
  });

  it('refuses a host one of whose addresses is not public, and one that resolves to nothing', async () => {
    const refused = await lookup(async () => ['93.184.216.34', '10.0.0.3'], { all: true });
    expect(refused.error?.code).toBe('EADDRNOTPUBLIC');
    expect(refused.error?.message).not.toMatch(/10\.0\.0\.3/);
    expect((await lookup(async () => ['::ffff:169.254.169.254'], {})).error?.code).toBe('EADDRNOTPUBLIC');
    expect((await lookup(async () => [], {})).error?.code).toBe('ENOTFOUND');
  });
});

describe('GuardedFetch', () => {
  let server: Server;
  let port: number;
  const connections: Socket[] = [];
  beforeAll(async () => {
    server = createServer(socket => {
      connections.push(socket);
      socket.destroy();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise(resolve => server.close(resolve)));

  it('refuses a host that resolves to a public address for the check and a private one for the connection (DNS rebinding), without connecting', async () => {
    let asked = 0;
    // The first answer is the check's, the next ones the connection's: public, then this machine.
    const rebinding: HostResolver = async () => (asked++ === 0 ? ['93.184.216.34'] : ['127.0.0.1']);
    const guarded = new GuardedFetch({ resolve: rebinding, timeoutMs: 3000 });

    const answered = await guarded.get(`https://rebind.example:${port}/calendar.ics`);

    expect(answered).toEqual({ refused: 'notAllowed', reason: NOT_ALLOWED });
    expect(asked).toBeGreaterThanOrEqual(2);
    expect(connections).toHaveLength(0);
  });

  it('answers the body of a public https address, asked with a manual redirect, and the address it was read at', async () => {
    const { calls, guarded } = network(
      { 'cal.example': ['93.184.216.34'] },
      {
        'https://cal.example/a.ics': () =>
          new Response('BEGIN:VCALENDAR', { status: 200, headers: { 'content-type': 'text/calendar' } }),
      },
    );
    const answered = await guarded.get('https://cal.example/a.ics', { accept: 'text/calendar' });
    expect(answered).toMatchObject({ contentType: 'text/calendar' });
    expect(new TextDecoder().decode((answered as { bytes: Uint8Array }).bytes)).toBe('BEGIN:VCALENDAR');
    expect(calls[0].init.redirect).toBe('manual');
    expect(calls[0].init.headers).toEqual({ accept: 'text/calendar' });
  });

  it('refuses http, credentials, local names, private hosts and private IP literals before connecting, with a reason that names none of them', async () => {
    const { calls, guarded } = network(
      { 'inside.example': ['10.0.0.3'], 'two.example': ['93.184.216.34', 'fd00::1'] },
      {},
    );
    for (const address of [
      'http://cal.example/a.ics',
      'https://user:pw@cal.example/a.ics',
      'https://localhost/a.ics',
      'https://inside.example/a.ics',
      'https://two.example/a.ics',
      'https://10.0.0.3/a.ics',
      'https://[::ffff:10.0.0.3]/a.ics',
      'https://[2002:a00:3::1]/a.ics',
      'https://[64:ff9b::a00:3]/a.ics',
      'https://0x7f.1/a.ics',
      'not an address',
    ]) {
      const answered = await guarded.get(address);
      expect([address, answered]).toEqual([address, { refused: 'notAllowed', reason: NOT_ALLOWED }]);
    }
    expect(calls).toEqual([]);
  });

  it('checks every redirect, and refuses one to a private host without fetching it', async () => {
    const { calls, guarded } = network(
      { 'cal.example': ['93.184.216.34'], 'inside.example': ['192.168.1.4'] },
      {
        'https://cal.example/moved': () =>
          new Response('', { status: 302, headers: { location: 'https://inside.example/secret' } }),
        'https://cal.example/to-http': () =>
          new Response('', { status: 301, headers: { location: 'http://cal.example/plain' } }),
      },
    );
    expect(await guarded.get('https://cal.example/moved')).toEqual({ refused: 'notAllowed', reason: NOT_ALLOWED });
    expect(await guarded.get('https://cal.example/to-http')).toEqual({ refused: 'notAllowed', reason: NOT_ALLOWED });
    expect(calls.map(call => call.url)).toEqual(['https://cal.example/moved', 'https://cal.example/to-http']);
  });

  it('cuts a body past the limit while it streams, and refuses a declared one before reading it', async () => {
    let served = 0;
    const { guarded } = network(
      { 'cal.example': ['93.184.216.34'] },
      {
        'https://cal.example/endless.ics': () =>
          new Response(
            new ReadableStream<Uint8Array>({
              pull(controller) {
                served += 256;
                controller.enqueue(new Uint8Array(256));
                if (served >= 1_000_000) controller.close();
              },
            }),
            { status: 200 },
          ),
        'https://cal.example/declared.ics': () =>
          new Response('small', { status: 200, headers: { 'content-length': '5000' } }),
      },
    );
    expect(await guarded.get('https://cal.example/endless.ics')).toMatchObject({ refused: 'tooLarge' });
    expect(served).toBeLessThan(4096);
    expect(await guarded.get('https://cal.example/declared.ics')).toMatchObject({ refused: 'tooLarge' });
  });

  it('answers a network error, a status that is not a success and a host that does not resolve as unreachable, naming no address', async () => {
    const { guarded } = network(
      { 'cal.example': ['93.184.216.34'] },
      { 'https://cal.example/gone.ics': () => new Response('', { status: 410 }) },
    );
    const failed = await guarded.get('https://cal.example/refused.ics');
    expect(failed).toMatchObject({ refused: 'unreachable' });
    expect(JSON.stringify(failed)).not.toMatch(/93\.184|ECONNREFUSED/);
    expect(await guarded.get('https://cal.example/gone.ics')).toEqual({
      refused: 'unreachable',
      reason: 'The address answered 410.',
    });
    expect(await guarded.get('https://nowhere.example/a.ics')).toMatchObject({ refused: 'unreachable' });
  });

  it('in the shape of fetch, follows checked redirects, answers a manual one as it is, and throws a refusal', async () => {
    const { calls, guarded } = network(
      { 'client.example': ['93.184.216.34'], 'inside.example': ['10.1.1.1'] },
      {
        'https://client.example/jwks': () => new Response('', { status: 302, headers: { location: '/keys.json' } }),
        'https://client.example/keys.json': () => new Response('{"keys":[]}', { status: 200 }),
        'https://client.example/evil': () =>
          new Response('', { status: 302, headers: { location: 'https://inside.example/' } }),
      },
    );
    const asFetch = guarded.asFetch();

    const followed = await asFetch('https://client.example/jwks', { dispatcher: 'ignored' } as RequestInit);
    expect(await followed.json()).toEqual({ keys: [] });
    const manual = await asFetch('https://client.example/jwks', { redirect: 'manual' });
    expect(manual.status).toBe(302);
    await expect(asFetch('https://client.example/evil')).rejects.toThrow('fetch failed');
    await expect(asFetch('https://169.254.169.254/latest/meta-data')).rejects.toThrow('fetch failed');
    expect(calls.every(call => call.init.redirect === 'manual')).toBe(true);
    expect(calls.map(call => call.url)).not.toContain('https://inside.example/');
  });
});
