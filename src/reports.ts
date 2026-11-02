import { FastifyInstance } from 'fastify';
import { iso } from './dates';
import { all, Database, one } from './db';
import { readRange } from './listings';
import { host } from './payments';

const startOf = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** What a host reads of the money of their bookings (request 35 and later). */
export function reportRoutes(app: FastifyInstance, db: Database) {
  /**
   * Every movement of the money of the host's bookings in the range, oldest first, when the provider
   * said it happened; the balance is every line up to the end of the range.
   */
  app.get('/hosts/me/statement', async request => {
    const caller = await host(db, request);
    const { from, to } = readRange(request);
    const lines = await all(
      db,
      'SELECT * FROM ledger WHERE host_id = ? AND at >= ? AND at < ? ORDER BY at, seq',
      caller.id,
      startOf(from),
      startOf(to),
    );
    const balance = await one(
      db,
      'SELECT COALESCE(SUM(amount), 0) AS total FROM ledger WHERE host_id = ? AND at < ?',
      caller.id,
      startOf(to),
    );
    return {
      lines: lines.map(line => ({
        at: iso(Number(line.at)),
        type: line.type,
        bookingId: line.booking_id,
        amount: Number(line.amount),
      })),
      balance: Number(balance?.total),
    };
  });
}
