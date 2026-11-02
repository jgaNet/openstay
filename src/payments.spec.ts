import { FakeProvider, fakeProvider } from './fake-provider';
import { testApplication, TestApplication } from './testing';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Reads until `expected` holds, or gives the last read. */
async function until<T>(read: () => Promise<T>, expected: (value: T) => boolean, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  let value = await read();
  while (!expected(value) && Date.now() < end) {
    await pause(50);
    value = await read();
  }
  return value;
}

describe('payments', () => {
  let t: TestApplication;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = await fakeProvider();
    t = await testApplication({ ...provider.settings });
    provider.attach(t.app.address);
  });
  afterAll(async () => {
    await t.stop();
    await provider.close();
  });

  it('opens one payout account per host, changed by the provider only (request 26)', async () => {
    const host = await t.account(['host']);
    const traveller = await t.account();
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).status).toBe(404);
    expect((await t.call('POST', '/hosts/me/payout-account', traveller.token)).status).toBe(403);
    const opened = (await t.call('POST', '/hosts/me/payout-account', host.token)).body;
    expect(opened).toMatchObject({ status: 'pending', onboardingUrl: expect.stringContaining('https://fake/acct_') });
    expect((await t.call('POST', '/hosts/me/payout-account', host.token)).body).toEqual(opened);
    const providerId = String(opened.onboardingUrl).replace('https://fake/', '');

    const data = { ...provider.objects.get(providerId), status: 'enabled' };
    expect(await provider.send('account.updated', data, { secret: 'wrong' })).toBe(400);
    expect(await provider.send('account.updated', data, { age: 301 })).toBe(400);
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).body.status).toBe('pending');
    expect(await provider.account(providerId, 'enabled')).toBe(200);
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).body.status).toBe('enabled');
    // An older word arriving late changes nothing.
    expect(await provider.send('account.updated', { ...data, status: 'disabled' }, { age: 100 })).toBe(200);
    expect((await t.call('GET', '/hosts/me/payout-account', host.token)).body.status).toBe('enabled');
    expect(await provider.send('account.updated', { id: 'acct_elsewhere', status: 'enabled' })).toBe(200);
  });
});

export { pause, until };
