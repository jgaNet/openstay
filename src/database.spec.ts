import { Database, MIGRATIONS, numberParameters, openDatabase } from './database';
import { newTestDatabase, TestDatabase } from './test-database';

describe('the database', () => {
  let testDatabase: TestDatabase;
  let opened: Database[] = [];

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
    opened = [];
  });

  afterEach(async () => {
    for (const database of opened) {
      await database.close();
    }
    await testDatabase.drop();
  });

  async function open(url = testDatabase.url): Promise<Database> {
    const database = await openDatabase(url);
    opened.push(database);
    return database;
  }

  it('prepares an empty database: every table the application keeps exists, and it is at the latest version', async () => {
    const database = await open();

    const tables = await database.all<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`,
    );
    expect(tables.map(table => table.table_name)).toEqual(expect.arrayContaining(['accounts', 'bookings', 'payouts']));
    expect(await database.get('SELECT version FROM schema_version')).toEqual({ version: MIGRATIONS.length });
  });

  it('opens a prepared database as it is: what it kept is still there, and nothing is prepared again', async () => {
    const first = await open();
    await first.run(
      "INSERT INTO accounts (id, email, password_hash, roles, created_at) VALUES ('a', 'x@y.z', 'h', '[]', 't')",
    );
    await first.close();
    opened = [];

    const second = await open();

    expect(await second.get('SELECT COUNT(*) AS count FROM accounts')).toEqual({ count: 1 });
  });

  it('prepares a database once when two servers open it at the same moment', async () => {
    const [first, second] = await Promise.all([open(), open()]);

    expect(await first.get('SELECT version FROM schema_version')).toEqual({ version: MIGRATIONS.length });
    expect(await second.get('SELECT COUNT(*) AS count FROM schema_version')).toEqual({ count: 1 });
  });

  it('rolls back everything a transaction wrote when one of its steps fails', async () => {
    const database = await open();

    await expect(
      database.transaction(async () => {
        await database.run(
          "INSERT INTO accounts (id, email, password_hash, roles, created_at) VALUES ('a', 'x@y.z', 'h', '[]', 't')",
        );
        throw new Error('a refusal part-way');
      }),
    ).rejects.toThrow('a refusal part-way');

    expect(await database.get('SELECT COUNT(*) AS count FROM accounts')).toEqual({ count: 0 });
  });

  it('refuses a transaction started within another one', async () => {
    const database = await open();

    await expect(database.transaction(() => database.transaction(async () => undefined))).rejects.toThrow(
      'cannot start within another',
    );
  });

  it('numbers the parameters of a statement in order, and leaves a question mark inside a string alone', () => {
    expect(numberParameters("SELECT '?' AS literal, ? AS a, ? AS b")).toBe("SELECT '?' AS literal, $1 AS a, $2 AS b");
  });
});
