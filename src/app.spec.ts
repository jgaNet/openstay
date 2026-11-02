import { createApplication } from './app';
import { testDatabase } from './testing/database';

/** Puts an environment variable back as it was, deleting it when it was not set. */
function restore(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

describe('the application', () => {
  it('starts, answers under its prefix, and stops', async () => {
    const app = await createApplication({ databaseUrl: await testDatabase() });
    await app.start(0);
    const response = await fetch(`${app.address}/${app.apiPrefix}/nothing-here`);
    expect(response.status).toBe(404);
    await app.stop();
  });

  it('refuses to start without a database URL, the database being the one OpenStay keeps its state in', async () => {
    await expect(createApplication({ databaseUrl: undefined })).rejects.toThrow('DATABASE_URL is needed');
  });

  it('keeps its state in the database at DATABASE_URL, which two servers given the same URL share', async () => {
    const databaseUrl = await testDatabase();
    const first = await createApplication({ databaseUrl });
    const second = await createApplication({ databaseUrl });
    await first.start(0);
    await second.start(0);
    try {
      const signedUp = await fetch(`${first.address}/${first.apiPrefix}/accounts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'shared@example.com', password: 'correct horse', roles: ['traveller'] }),
      });
      expect(signedUp.status).toBe(201);
      const signedIn = await fetch(`${second.address}/${second.apiPrefix}/accounts/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'shared@example.com', password: 'correct horse' }),
      });
      expect(signedIn.status).toBe(200);
    } finally {
      await first.stop();
      await second.stop();
    }
  });

  it('reads DATABASE_URL from the environment, and no longer a database file path', async () => {
    const saved = { url: process.env.DATABASE_URL, path: process.env.DATABASE_PATH };
    process.env.DATABASE_URL = await testDatabase();
    process.env.DATABASE_PATH = '/nonexistent-directory/openstay.db';
    try {
      const app = await createApplication();
      await app.start(0);
      const response = await fetch(`${app.address}/${app.apiPrefix}/accounts/me`);
      expect(response.status).toBe(401);
      await app.stop();
    } finally {
      restore('DATABASE_URL', saved.url);
      restore('DATABASE_PATH', saved.path);
    }
  });
});
