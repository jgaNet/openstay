import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Agenda } from '@Contexts/Trips/Domain/Agenda/Agenda';
import { AgendaEntry, AgendaSnapshot, PassedActivity } from '@Contexts/Trips/Domain/Agenda/DTOs';
import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';

import { AGENDAS_SCHEMA } from './TripsSchema';

/** One agenda row, as the database keeps it (ADR 193). */
export type AgendaRow = {
  id: string;
  owner_id: string;
  calendar_secret: string;
  entries: AgendaEntry[];
  /** None in a row saved before a pass was kept. */
  passed?: PassedActivity[] | null;
  created_at: string;
  version: number;
};

/** A row as the agenda it was saved as, with its version. */
export function agendaSnapshotOf(row: AgendaRow): AgendaSnapshot {
  return {
    id: row.id,
    version: row.version,
    ownerId: row.owner_id,
    calendarSecret: row.calendar_secret,
    entries: row.entries,
    passed: row.passed ?? [],
    createdAt: row.created_at,
  };
}

/** The agendas in the database, read as the aggregates they make and saved at the version they were read at. */
export class PostgresAgendas implements IAgendaRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', AGENDAS_SCHEMA);
  }

  async findByOwner(accountId: string): Promise<Agenda | null> {
    const row = await this.database.get<AgendaRow>('SELECT * FROM agendas WHERE owner_id = ?', accountId);
    return row ? Agenda.fromSnapshot(agendaSnapshotOf(row)) : null;
  }

  async save(agenda: Agenda): Promise<IResult<undefined>> {
    const s = agenda.toSnapshot();
    const entries = JSON.stringify(s.entries);
    const passed = JSON.stringify(s.passed ?? []);
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO agendas (id, owner_id, calendar_secret, entries, passed, created_at, version)
             VALUES (?, ?, ?, ?::jsonb, ?::jsonb, ?, 1) ON CONFLICT DO NOTHING`,
            s.id,
            s.ownerId,
            s.calendarSecret,
            entries,
            passed,
            s.createdAt,
          )
        : await this.database.run(
            'UPDATE agendas SET calendar_secret = ?, entries = ?::jsonb, passed = ?::jsonb, version = ? WHERE id = ? AND version = ?',
            s.calendarSecret,
            entries,
            passed,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Trips', 'The agenda changed since it was read', { agendaId: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
