import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Allotment } from '@Contexts/Hotels/Domain/Allotment/Allotment';
import { AllotmentSnapshot } from '@Contexts/Hotels/Domain/Allotment/DTOs';
import { IAllotmentRepository } from '@Contexts/Hotels/Domain/Allotment/Ports/IAllotmentRepository';

import { HOTELS_SCHEMA } from './HotelsSchema';

/** One allotment row, as the database keeps it; its units are one JSON array in their order. */
export type AllotmentRow = {
  id: string;
  room_type_id: string;
  establishment_id: string;
  account_id: string;
  unit_ids: string;
  from_night: string;
  to_night: string;
  guests: number;
  allotted_at: string;
  version: number;
};

/** A row as the allotment it was saved as, with its version. */
export function allotmentSnapshotOf(row: AllotmentRow): AllotmentSnapshot {
  return {
    id: row.id,
    version: row.version,
    roomTypeId: row.room_type_id,
    establishmentId: row.establishment_id,
    accountId: row.account_id,
    unitIds: JSON.parse(row.unit_ids) as string[],
    from: row.from_night,
    to: row.to_night,
    guests: row.guests,
    allottedAt: row.allotted_at,
  };
}

/** The allotments in the database, saved at the version they were read at (CONC-OPTIMISTIC); an allotment is not changed once made. */
export class PostgresAllotments implements IAllotmentRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('hotels', HOTELS_SCHEMA);
  }

  async findById(id: string): Promise<Allotment | null> {
    const row = await this.database.get<AllotmentRow>('SELECT * FROM allotments WHERE id = ?', id);
    return row ? Allotment.fromSnapshot(allotmentSnapshotOf(row)) : null;
  }

  async save(allotment: Allotment): Promise<IResult<undefined>> {
    const s = allotment.toSnapshot();
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO allotments (id, room_type_id, establishment_id, account_id, unit_ids, from_night, to_night, guests,
               allotted_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            s.id,
            s.roomTypeId,
            s.establishmentId,
            s.accountId,
            JSON.stringify(s.unitIds),
            s.from,
            s.to,
            s.guests,
            s.allottedAt,
          )
        : await this.database.run(
            'UPDATE allotments SET version = ? WHERE id = ? AND version = ?',
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Hotels', 'The allotment changed since it was read', { id: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
