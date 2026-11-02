import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { NoticeKind } from '@Contexts/Notifications/Domain/Delivery/NoticeKind';
import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';

type DeliveryRow = {
  id: string;
  kind: string;
  host_id: string;
  booking_id: string;
  accepted: number;
  version: number;
};

const COLUMNS = 'id, kind, host_id, booking_id, accepted, version';

/** Deliveries in the application's database; a change is `UPDATE ... WHERE version = ?`. */
export class PostgresDeliveryRepository implements IDeliveryRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findById(id: Id): Promise<Delivery | undefined> {
    const row = (await this.db.writer.get(`SELECT ${COLUMNS} FROM deliveries WHERE id = ?`, id.value)) as
      DeliveryRow | undefined;
    return row ? rehydrate(row) : undefined;
  }

  async findByBooking(bookingId: string): Promise<Delivery | undefined> {
    const row = (await this.db.writer.get(`SELECT ${COLUMNS} FROM deliveries WHERE booking_id = ?`, bookingId)) as
      DeliveryRow | undefined;
    return row ? rehydrate(row) : undefined;
  }

  async findOwed(): Promise<Delivery[]> {
    const rows = (await this.db.writer.all(
      `SELECT ${COLUMNS} FROM deliveries WHERE accepted = 0 ORDER BY seq ASC`,
    )) as DeliveryRow[];
    return rows.map(rehydrate);
  }

  async save(delivery: Delivery): Promise<IResult<unknown>> {
    const s = delivery.toSnapshot();
    try {
      if (s.version === 0) {
        await this.db.writer.run(
          `INSERT INTO deliveries (${COLUMNS}) VALUES (?, ?, ?, ?, ?, 1)`,
          s.id,
          s.kind,
          s.hostId,
          s.bookingId,
          s.accepted ? 1 : 0,
        );
        return Result.ok();
      }
      const { changes } = await this.db.writer.run(
        'UPDATE deliveries SET accepted = ?, version = ? WHERE id = ? AND version = ?',
        s.accepted ? 1 : 0,
        s.version + 1,
        s.id,
        s.version,
      );
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Delivery', 'The delivery changed since it was read', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function rehydrate(row: DeliveryRow): Delivery {
  return Delivery.fromSnapshot({
    id: row.id,
    kind: row.kind as NoticeKind,
    hostId: row.host_id,
    bookingId: row.booking_id,
    accepted: row.accepted === 1,
    version: row.version,
  });
}
