import { generateKeyPairSync } from 'node:crypto';

import type { JWK } from 'oidc-provider';

import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PendingSignIns } from './pendingSignIns';

const key = (): JWK => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }) as JWK;

describe('The sign-ins waiting for their second factor (ADR 137, ADR 220)', () => {
  let database: PostgresDatabase;
  const signingKey = key();

  beforeEach(async () => {
    database = await openEphemeralDatabase();
  });
  afterEach(() => database.close());

  const pendingOn = async (options: { key?: JWK; ttlMs?: number; now?: () => Date } = {}) => {
    const pending = new PendingSignIns(database, options.key ?? signingKey, options.ttlMs, options.now);
    await database.migrate();
    return pending;
  };

  it('holds the first step of an interaction until it is dropped', async () => {
    const pending = await pendingOn();
    await pending.hold('uid-1', { email: 'ana@example.com', password: 'a-long-password' });
    expect(await pending.of('uid-1')).toEqual({ email: 'ana@example.com', password: 'a-long-password' });
    expect(await pending.of('uid-2')).toBeUndefined();
    await pending.drop('uid-1');
    expect(await pending.of('uid-1')).toBeUndefined();
  });

  it('answers the second step on another copy of the API than the one that held the first', async () => {
    const first = await pendingOn();
    const second = new PendingSignIns(database, signingKey);
    await first.hold('uid-1', { email: 'ana@example.com', password: 'a-long-password' });
    expect(await second.of('uid-1')).toEqual({ email: 'ana@example.com', password: 'a-long-password' });
  });

  it('forgets a first step past its time', async () => {
    let now = new Date('2027-01-04T08:00:00.000Z');
    const pending = await pendingOn({ ttlMs: 1_000, now: () => now });
    await pending.hold('uid-1', { email: 'ana@example.com', password: 'a-long-password' });
    now = new Date('2027-01-04T08:00:00.999Z');
    expect(await pending.of('uid-1')).toBeDefined();
    now = new Date('2027-01-04T08:00:01.000Z');
    expect(await pending.of('uid-1')).toBeUndefined();
  });

  it('never stores the password in the clear, and opens nothing under another key or for another interaction', async () => {
    const pending = await pendingOn();
    await pending.hold('uid-1', { email: 'ana@example.com', password: 'a-long-password' });
    const rows = await database.all<{ sealed: string }>('SELECT sealed FROM oauth_pending_sign_ins');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.sealed).not.toContain('a-long-password');
    expect(rows[0]!.sealed).not.toContain('ana@example.com');

    expect(await new PendingSignIns(database, key()).of('uid-1')).toBeUndefined();
    await database.run(`UPDATE oauth_pending_sign_ins SET uid = 'uid-2'`);
    expect(await pending.of('uid-2')).toBeUndefined();
  });
});
