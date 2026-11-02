import { createApplication } from './app';
import { freshDatabase } from './testing';

describe('the application', () => {
  it('starts, answers under its prefix, and stops', async () => {
    const database = await freshDatabase();
    const app = await createApplication({ databaseUrl: database.url });
    await app.start(0);
    const response = await fetch(`${app.address}/${app.apiPrefix}/nothing-here`);
    expect(response.status).toBe(404);
    await app.stop();
    await database.drop();
  });
});
