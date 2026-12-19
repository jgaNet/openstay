import { Client } from 'pg';

import { PostgresLeadership } from './PostgresLeadership';
import { createEphemeralUrl } from './ephemeral';

describe('PostgresLeadership', () => {
  it('lets one process of those sharing a database lead, and keeps it leading', async () => {
    const url = await createEphemeralUrl();
    const one = new PostgresLeadership(url);
    const two = new PostgresLeadership(url);

    expect(await one.leads()).toBe(true);
    expect(await two.leads()).toBe(false);
    expect(await one.leads()).toBe(true);
    expect(await two.leads()).toBe(false);

    await one.close();
    await two.close();
  });

  it('hands the lead to another when the leader stops', async () => {
    const url = await createEphemeralUrl();
    const one = new PostgresLeadership(url);
    const two = new PostgresLeadership(url);
    expect(await one.leads()).toBe(true);
    expect(await two.leads()).toBe(false);

    await one.close();

    expect(await two.leads()).toBe(true);
    expect(await one.leads()).toBe(false);
    await two.close();
  });

  it('hands the lead on when the leader loses its connection, and no longer leads itself', async () => {
    const url = await createEphemeralUrl();
    const one = new PostgresLeadership(url);
    const two = new PostgresLeadership(url);
    expect(await one.leads()).toBe(true);

    const admin = new Client({ connectionString: url });
    await admin.connect();
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND objid = 7102 AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    );
    await admin.end();

    expect(await two.leads()).toBe(true);
    expect(await one.leads()).toBe(false);
    await one.close();
    await two.close();
  });

  it('asks once when asked twice at the same time', async () => {
    const url = await createEphemeralUrl();
    const one = new PostgresLeadership(url);
    expect(await Promise.all([one.leads(), one.leads()])).toEqual([true, true]);
    await one.close();
  });
});
