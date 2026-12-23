import { OperationStatus } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IOperationRecords } from '@Contexts/Tracker/Application/Ports/IOperationRecords';
import { OperationRecord } from '@Contexts/Tracker/Application/ReadModel/OperationRecord';

/**
 * The operations a client may follow after its 202, kept in the database so they outlive the process; with the administrator
 * acting as the caller, when one was (ADR 125).
 */
export const OPERATION_RECORDS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS tracker_operations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL,
    trace_id TEXT NOT NULL,
    subject_id TEXT,
    result TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE INDEX IF NOT EXISTS tracker_operations_trace ON tracker_operations (trace_id);
  ALTER TABLE tracker_operations ADD COLUMN IF NOT EXISTS acting_administrator_id TEXT;
`;

type Row = {
  id: string;
  name: string;
  status: OperationStatus;
  trace_id: string;
  subject_id: string | null;
  acting_administrator_id: string | null;
  result: string | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
};

/** How far an operation has gone: PENDING, then SENT, then its outcome; a save never takes it back. */
const RANK = (status: string) => `CASE ${status} WHEN 'PENDING' THEN 0 WHEN 'SENT' THEN 1 ELSE 2 END`;

export class PostgresOperationRecords implements IOperationRecords {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('tracker', OPERATION_RECORDS_SCHEMA);
  }

  /**
   * A write of its own turn: the bus saves it outside any transaction, and must not join one. The saves of one operation are not
   * ordered (two connections of the pool, and without a write turn under WRITE_LOCKS=resources, ADR 217): a record is never taken
   * back to an earlier status, so a PENDING that arrives after the outcome leaves the outcome as it is.
   */
  async save(record: OperationRecord): Promise<void> {
    await this.database.exclusive(() =>
      this.database.run(
        `INSERT INTO tracker_operations (id, name, status, trace_id, subject_id, acting_administrator_id, result, error, created_at, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, result = excluded.result,
           error = excluded.error, finished_at = excluded.finished_at
         WHERE ${RANK('tracker_operations.status')} < ${RANK('excluded.status')}`,
        record.id,
        record.name,
        record.status,
        record.traceId,
        record.subjectId ?? null,
        record.actingAdministratorId ?? null,
        record.result === undefined ? null : JSON.stringify(record.result),
        record.error === undefined ? null : JSON.stringify(record.error),
        record.createdAt.toISOString(),
        record.finishedAt?.toISOString() ?? null,
      ),
    );
  }

  async findById(id: string): Promise<OperationRecord | null> {
    const row = await this.database.get<Row>('SELECT * FROM tracker_operations WHERE id = ?', id);
    return row ? toRecord(row) : null;
  }

  async findAll(): Promise<OperationRecord[]> {
    const rows = await this.database.all<Row>('SELECT * FROM tracker_operations ORDER BY created_at COLLATE "C"');
    return rows.map(toRecord);
  }

  async findByTraceId(traceId: string): Promise<OperationRecord[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM tracker_operations WHERE trace_id = ? ORDER BY created_at COLLATE "C"',
      traceId,
    );
    return rows.map(toRecord);
  }
}

/** The name of the rule that refused. A record written before the error was a name holds the `{ type, message }` it was. */
function errorName(stored: string | { type: string }): string {
  return typeof stored === 'string' ? stored : stored.type;
}

function toRecord(row: Row): OperationRecord {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    traceId: row.trace_id,
    subjectId: row.subject_id ?? undefined,
    ...(row.acting_administrator_id ? { actingAdministratorId: row.acting_administrator_id } : {}),
    result: row.result === null ? undefined : JSON.parse(row.result),
    error: row.error === null ? undefined : errorName(JSON.parse(row.error)),
    createdAt: new Date(row.created_at),
    finishedAt: row.finished_at === null ? undefined : new Date(row.finished_at),
  };
}
