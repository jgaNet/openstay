import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from './app';

describe('the application', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-app-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('starts, answers under its prefix, and stops', async () => {
    const app = await createApplication({ databasePath: join(folder, 'openstay.db') });
    await app.start(0);
    const response = await fetch(`${app.address}/${app.apiPrefix}/nothing-here`);
    expect(response.status).toBe(404);
    await app.stop();
  });
});
