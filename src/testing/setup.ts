import { cleanUpTestDatabases, dropTestSchemas } from './database';

afterEach(async () => {
  await cleanUpTestDatabases();
});

afterAll(async () => {
  await cleanUpTestDatabases();
  await dropTestSchemas();
});
