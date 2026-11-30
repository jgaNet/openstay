import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IAllotmentQueries } from '@Contexts/Hotels/Domain/Allotment/Ports/IAllotmentQueries';
import { AllotmentView } from '@Contexts/Hotels/Domain/Allotment/ReadModels';

import { AllotmentRow, allotmentSnapshotOf } from './PostgresAllotments';
import { HOTELS_SCHEMA } from './HotelsSchema';

/** What the reader of an allotment reads, over the allotments table. */
export class PostgresAllotmentQueries implements IAllotmentQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('hotels', HOTELS_SCHEMA);
  }

  async findView(id: string): Promise<AllotmentView | null> {
    const row = await this.database.get<AllotmentRow>('SELECT * FROM allotments WHERE id = ?', id);
    if (!row) return null;
    const s = allotmentSnapshotOf(row);
    return {
      id: s.id,
      roomTypeId: s.roomTypeId,
      establishmentId: s.establishmentId,
      accountId: s.accountId,
      unitIds: s.unitIds,
      from: s.from,
      to: s.to,
      guests: s.guests,
      allottedAt: s.allottedAt,
    };
  }
}
