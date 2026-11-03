import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import { IOperationRecords } from '@Contexts/Tracker/Application/Ports/IOperationRecords';
import { OperationRecord } from '@Contexts/Tracker/Application/ReadModel/OperationRecord';

/** The Tracker's records in the application's database, so that an operation is followed across a restart. */
export class PostgresOperationRecords implements IOperationRecords {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS tracker',
      'CREATE TABLE IF NOT EXISTS tracker.operation_records (id TEXT PRIMARY KEY, seq BIGINT GENERATED ALWAYS AS IDENTITY, trace_id TEXT NOT NULL, record TEXT NOT NULL)',
    );
  }

  /** The saves under way: the bus records an operation without waiting, so a read waits for them (read-your-writes). */
  private saving = new Set<Promise<unknown>>();

  async save(record: OperationRecord): Promise<void> {
    const saving = this.write(record);
    this.saving.add(saving);
    try {
      await saving;
    } finally {
      this.saving.delete(saving);
    }
  }

  /**
   * The Tracker follows operations from outside of them: a record is written on a connection of the pool, never in the
   * transaction another operation holds open, whose rollback (a refused command) would take the record with it.
   */
  private async run<R>(sql: string, params: unknown[]): Promise<{ rows: R[] }> {
    const { rows } = await this.database.queryStandalone<R>(sql, params);
    return { rows };
  }

  private async settled(): Promise<void> {
    await Promise.allSettled([...this.saving]);
  }

  private async write(record: OperationRecord): Promise<void> {
    await this.run(
      `INSERT INTO tracker.operation_records (id, trace_id, record) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET trace_id = EXCLUDED.trace_id, record = EXCLUDED.record`,
      [record.id, record.traceId, JSON.stringify(record)],
    );
  }

  async findById(id: string): Promise<OperationRecord | null> {
    await this.settled();
    const { rows } = await this.run<{ record: string }>('SELECT record FROM tracker.operation_records WHERE id = $1', [
      id,
    ]);
    return rows[0] ? revive(rows[0].record) : null;
  }

  async findAll(): Promise<OperationRecord[]> {
    await this.settled();
    const { rows } = await this.run<{ record: string }>(
      'SELECT record FROM tracker.operation_records ORDER BY seq',
      [],
    );
    return rows.map(row => revive(row.record));
  }

  async findByTraceId(traceId: string): Promise<OperationRecord[]> {
    await this.settled();
    const { rows } = await this.run<{ record: string }>(
      'SELECT record FROM tracker.operation_records WHERE trace_id = $1 ORDER BY seq',
      [traceId],
    );
    return rows.map(row => revive(row.record));
  }
}

function revive(json: unknown): OperationRecord {
  const record = JSON.parse(String(json));
  return {
    ...record,
    createdAt: new Date(record.createdAt),
    finishedAt: record.finishedAt ? new Date(record.finishedAt) : undefined,
  };
}
