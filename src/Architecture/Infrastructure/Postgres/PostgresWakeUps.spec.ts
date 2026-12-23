import { Client } from 'pg';

import { PostgresDatabase } from './PostgresDatabase';
import { WAKING_CONNECTION } from './PostgresWakeUps';
import { createEphemeralUrl } from './ephemeral';

const until = async (holds: () => boolean, ms = 5_000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (holds()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The condition never held');
};

/** ADR 221: the processes sharing a database wake each other with LISTEN/NOTIFY. */
describe('PostgresWakeUps between two processes', () => {
  let url: string;
  let one: PostgresDatabase;
  let two: PostgresDatabase;
  beforeEach(async () => {
    url = await createEphemeralUrl();
    one = await PostgresDatabase.open(url);
    two = await PostgresDatabase.open(url);
  });
  afterEach(async () => {
    await one.close();
    await two.close();
  });

  it('wakes the other process, by the kind of wake-up, and never itself', async () => {
    const heard: string[] = [];
    const listening = one.wakeUps();
    listening.on('commands', () => heard.push('one: commands'));
    listening.on('leader', () => heard.push('one: leader'));
    await listening.listen();
    const sending = two.wakeUps();
    sending.on('commands', () => heard.push('two: commands'));
    await sending.listen();
    try {
      await sending.wake('commands');
      await until(() => heard.length > 0);
      await listening.wake('leader');
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(heard).toEqual(['one: commands']);
    } finally {
      await listening.close();
      await sending.close();
    }
  });

  it('listens again after its connection is lost, and calls its listeners once: a wake-up sent meanwhile was heard by nobody', async () => {
    const heard: string[] = [];
    const listening = one.wakeUps();
    listening.on('commands', () => heard.push('commands'));
    await listening.listen();
    const admin = new Client({ connectionString: url });
    await admin.connect();
    try {
      await admin.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1`,
        [WAKING_CONNECTION],
      );
      await until(() => heard.length === 1);
      await two.wakeUps().wake('commands');
      await until(() => heard.length === 2);
    } finally {
      await admin.end();
      await listening.close();
    }
  });

  it('hears nothing once closed', async () => {
    const heard: string[] = [];
    const listening = one.wakeUps();
    listening.on('commands', () => heard.push('commands'));
    await listening.listen();
    await listening.close();
    await two.wakeUps().wake('commands');
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(heard).toEqual([]);
  });
});
