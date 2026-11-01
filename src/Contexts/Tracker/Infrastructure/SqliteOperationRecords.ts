import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';
import { IOperationRecords } from '@Contexts/Tracker/Application/Ports/IOperationRecords';
import { OperationRecord } from '@Contexts/Tracker/Application/ReadModel/OperationRecord';

/** The Tracker's records in the application's database, so that an operation is followed across a restart. */
export class SqliteOperationRecords implements IOperationRecords {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(
      'CREATE TABLE IF NOT EXISTS operation_records (id TEXT PRIMARY KEY, trace_id TEXT NOT NULL, record TEXT NOT NULL)',
    );
  }

  async save(record: OperationRecord): Promise<void> {
    this.database.connection
      .prepare('INSERT OR REPLACE INTO operation_records (id, trace_id, record) VALUES (?, ?, ?)')
      .run(record.id, record.traceId, JSON.stringify(record));
  }

  async findById(id: string): Promise<OperationRecord | null> {
    const row = this.database.connection.prepare('SELECT record FROM operation_records WHERE id = ?').get(id);
    return row ? revive(row.record) : null;
  }

  async findAll(): Promise<OperationRecord[]> {
    return this.database.connection
      .prepare('SELECT record FROM operation_records ORDER BY rowid')
      .all()
      .map(row => revive(row.record));
  }

  async findByTraceId(traceId: string): Promise<OperationRecord[]> {
    return this.database.connection
      .prepare('SELECT record FROM operation_records WHERE trace_id = ? ORDER BY rowid')
      .all(traceId)
      .map(row => revive(row.record));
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
