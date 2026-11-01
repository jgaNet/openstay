import { startTestApplication } from './testing';

describe('the application', () => {
  it('starts, answers under its prefix, and stops', async () => {
    const client = await startTestApplication();
    const response = await client.request('GET', '/nothing-here');
    expect(response.status).toBe(404);
    await client.close();
  });
});
