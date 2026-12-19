import { Event } from '@Architecture/Domain';

import { PostgresDatabase } from './PostgresDatabase';
import { PostgresOutbox } from './PostgresOutbox';
import { PostgresUnitOfWork } from './PostgresUnitOfWork';
import { createEphemeralUrl } from './ephemeral';

class Fact extends Event<number> {}

/** ADR 184: each process relays the outbox entries it claimed, and no other process delivers them meanwhile. */
describe('PostgresOutbox shared by several processes', () => {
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

  const commit = async (...payloads: number[]) => {
    const unitOfWork = new PostgresUnitOfWork(one);
    await unitOfWork.beginTransaction();
    await unitOfWork.outbox.append(payloads.map(payload => new Fact({ name: 'Fact', payload })));
    await unitOfWork.commitTransaction();
  };
  const payloads = async (database: PostgresDatabase) =>
    (await new PostgresOutbox(database).pending()).map(entry => entry.event.payload as number);

  it('hands an entry to the one process that claimed it, in order, and again to that process', async () => {
    await commit(1, 2, 3);
    expect(await payloads(one)).toEqual([1, 2, 3]);
    expect(await payloads(two)).toEqual([]);
    expect(await payloads(one)).toEqual([1, 2, 3]);
  });

  it('never hands one entry to two processes claiming at the same time', async () => {
    await commit(...Array.from({ length: 40 }, (_, n) => n));
    const [first, second] = await Promise.all([payloads(one), payloads(two)]);
    expect([...first, ...second].sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, n) => n));
    expect(first.filter(payload => second.includes(payload))).toEqual([]);
  });

  it('lets another process deliver an entry given back, or whose claim has lapsed', async () => {
    await commit(1, 2);
    const [first, second] = await new PostgresOutbox(one).pending();
    await new PostgresOutbox(one).release(first.id);
    expect(await payloads(two)).toEqual([1]);

    await one.run(`UPDATE outbox SET claimed_until = now() - interval '1 second' WHERE id = ?`, second.id);
    expect(await payloads(two)).toEqual([1, 2]);
  });

  it('forgets an entry once published, for every process', async () => {
    await commit(1);
    const [entry] = await new PostgresOutbox(one).pending();
    await new PostgresOutbox(one).markPublished(entry.id);
    await one.run(`UPDATE outbox SET claimed_until = NULL`);
    expect(await payloads(two)).toEqual([]);
    expect(await payloads(one)).toEqual([]);
  });
});
