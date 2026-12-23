import { CommandEvent } from '@Architecture/Domain';

import { PostgresCommandStore } from './PostgresCommandStore';
import { PostgresDatabase } from './PostgresDatabase';
import { createEphemeralUrl } from './ephemeral';

class AddPhoto extends CommandEvent<{ listingId: string; bytes: Buffer; takenOn: Date }> {}

/** ADR 219: a command is stored before it runs, by one process, and taken by another only once that one's claim has lapsed. */
describe('PostgresCommandStore shared by several processes', () => {
  let one: PostgresDatabase;
  let two: PostgresDatabase;
  beforeEach(async () => {
    const url = await createEphemeralUrl();
    one = await PostgresDatabase.open(url);
    two = await PostgresDatabase.open(url);
    await one.migrate();
    await two.migrate();
  });
  afterEach(async () => {
    await one.close();
    await two.close();
  });

  const command = (id: string) => ({
    id,
    event: AddPhoto.set({ listingId: 'l1', bytes: Buffer.from([1, 2, 3]), takenOn: new Date('2026-12-20T10:00:00Z') }),
    traceId: `trace-${id}`,
    auth: { subjectId: 'host-1', clientName: 'Claude' },
  });
  const lapse = (database: PostgresDatabase, id: string) =>
    database.run(`UPDATE commands SET claimed_until = now() - interval '1 second' WHERE id = ?`, id);

  it('keeps a command claimed by the process that stored it: nobody else takes it while the claim holds', async () => {
    await new PostgresCommandStore(one).store(command('c1'));
    expect(await new PostgresCommandStore(two).lapsed()).toEqual([]);
    expect(await new PostgresCommandStore(one).lapsed()).toEqual([]);
  });

  it('hands a lapsed command to one process, as it was stored: its bytes, its date, its caller and its trace', async () => {
    await new PostgresCommandStore(one).store(command('c1'));
    await lapse(one, 'c1');
    const [taken] = await new PostgresCommandStore(two).lapsed();
    expect(taken.id).toBe('c1');
    expect(taken.event).toBeInstanceOf(CommandEvent);
    expect(taken.event.name).toBe(AddPhoto.name);
    const payload = taken.event.payload as { bytes: Uint8Array; takenOn: Date; listingId: string };
    expect(Buffer.from(payload.bytes)).toEqual(Buffer.from([1, 2, 3]));
    expect(payload.takenOn).toEqual(new Date('2026-12-20T10:00:00Z'));
    expect(taken).toMatchObject({ traceId: 'trace-c1', auth: { subjectId: 'host-1', clientName: 'Claude' } });
    // Taken, it is claimed again: the other process does not take it as well.
    expect(await new PostgresCommandStore(one).lapsed()).toEqual([]);
  });

  it('never hands one lapsed command to two processes recovering at the same time', async () => {
    const ids = Array.from({ length: 20 }, (_, n) => `c${n}`);
    for (const id of ids) await new PostgresCommandStore(one).store(command(id));
    await one.run(`UPDATE commands SET claimed_until = now() - interval '1 second'`);
    const [first, second] = await Promise.all([
      new PostgresCommandStore(one).lapsed(),
      new PostgresCommandStore(two).lapsed(),
    ]);
    const taken = [...first, ...second].map(each => each.id);
    expect(taken.sort()).toEqual([...ids].sort());
    expect(first.filter(each => second.some(other => other.id === each.id))).toEqual([]);
  });

  it('forgets a decided command, for every process', async () => {
    await new PostgresCommandStore(one).store(command('c1'));
    await new PostgresCommandStore(one).done('c1');
    await lapse(one, 'c1');
    expect(await new PostgresCommandStore(two).lapsed()).toEqual([]);
  });

  it('gives back, as its process stops, the commands it holds and no other process’s: another takes them at once (ADR 221)', async () => {
    await new PostgresCommandStore(one).store(command('mine'));
    await new PostgresCommandStore(two).store(command('theirs'));
    expect(await new PostgresCommandStore(one).release()).toBe(1);
    expect((await new PostgresCommandStore(two).lapsed()).map(each => each.id)).toEqual(['mine']);
    expect(await new PostgresCommandStore(one).release()).toBe(0);
  });
});
