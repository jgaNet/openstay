import { createApplication } from './app';
import { newTestDatabase, TestDatabase } from './test-database';

describe('the application', () => {
  let testDatabase: TestDatabase;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
  });

  afterEach(async () => {
    await testDatabase.drop();
  });

  it('starts, answers under its prefix, and stops', async () => {
    const app = await createApplication({ databaseUrl: testDatabase.url });
    await app.start(0);
    const response = await fetch(`${app.address}/${app.apiPrefix}/nothing-here`);
    expect(response.status).toBe(404);
    await app.stop();
  });

  it('refuses to start without a database to keep its state in', async () => {
    await expect(createApplication({ databaseUrl: '' })).rejects.toThrow('DATABASE_URL is required');
  });
});
