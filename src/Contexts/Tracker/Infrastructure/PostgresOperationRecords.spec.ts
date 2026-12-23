import { OperationStatus } from '@Architecture/Application';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { OperationRecord } from '@Contexts/Tracker/Application/ReadModel/OperationRecord';

import { PostgresOperationRecords } from './PostgresOperationRecords';

/**
 * An operation's record goes PENDING, then SENT, then its outcome, and never back: its saves are not ordered once the writes run side
 * by side (WRITE_LOCKS=resources, ADR 217), and a PENDING that arrives after the outcome must not leave it PENDING for good.
 */
describe('PostgresOperationRecords', () => {
  let database: PostgresDatabase;
  let records: PostgresOperationRecords;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
    records = new PostgresOperationRecords(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  const createdAt = new Date('2027-01-04T08:00:00.000Z');
  const record = (status: OperationStatus, extra: Partial<OperationRecord> = {}): OperationRecord => ({
    id: 'op_1',
    name: 'HoldNights',
    status,
    traceId: 'trace_1',
    createdAt,
    ...extra,
  });

  it('keeps an outcome when the PENDING of the same operation is saved after it', async () => {
    await records.save(record(OperationStatus.SUCCESS, { result: { id: 'hold_1' }, finishedAt: createdAt }));
    await records.save(record(OperationStatus.PENDING));

    expect(await records.findById('op_1')).toMatchObject({ status: 'SUCCESS', result: { id: 'hold_1' } });
  });

  it('keeps an outcome when a SENT arrives after it, and SENT when a PENDING does', async () => {
    await records.save(record(OperationStatus.SENT));
    await records.save(record(OperationStatus.PENDING));
    expect((await records.findById('op_1'))!.status).toBe('SENT');

    await records.save(record(OperationStatus.ERROR, { error: 'TooManyHolds', finishedAt: createdAt }));
    await records.save(record(OperationStatus.SENT));
    expect(await records.findById('op_1')).toMatchObject({ status: 'ERROR', error: 'TooManyHolds' });
  });

  it('goes forward: PENDING, then SENT, then the outcome', async () => {
    await records.save(record(OperationStatus.PENDING));
    await records.save(record(OperationStatus.SENT));
    await records.save(record(OperationStatus.SUCCESS, { result: { id: 'hold_1' }, finishedAt: createdAt }));

    expect(await records.findById('op_1')).toMatchObject({ status: 'SUCCESS', result: { id: 'hold_1' } });
  });
});
