import { createApplication } from './app';

const app = await createApplication();
await app.start();
process.stdout.write(`listening on ${app.address}/${app.apiPrefix}\n`);

// An ordinary stop finishes what it was doing; anything it leaves undone is done after the next start.
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    void app.stop().finally(() => process.exit(0));
  });
