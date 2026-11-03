import { testDatabaseUrl } from './testing/test-database';
import { createApplication } from './app';

describe('the application', () => {
  it('starts, answers under its prefix, and stops', async () => {
    const app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    const response = await fetch(`${app.address}/${app.apiPrefix}/nothing-here`);
    expect(response.status).toBe(404);
    await app.stop();
  });

  it('starts without a payment provider, and refuses one set without its key', async () => {
    const app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    expect((await fetch(`${app.address}/${app.apiPrefix}/listings`)).status).not.toBe(500);
    await app.stop();

    await expect(
      createApplication({ databaseUrl: await testDatabaseUrl(), paymentProviderUrl: 'https://provider.example' }),
    ).rejects.toThrow('PAYMENT_PROVIDER_KEY must be set when PAYMENT_PROVIDER_URL is');
    await expect(
      createApplication({
        databaseUrl: await testDatabaseUrl(),
        paymentProviderUrl: 'provider.example',
        paymentProviderKey: 'k',
      }),
    ).rejects.toThrow('PAYMENT_PROVIDER_URL must be an http or https URL');
  });
});
