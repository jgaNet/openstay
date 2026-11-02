import { FastifyInstance } from 'fastify';
import { isDate, iso } from './dates';
import { all, Database, one } from './db';
import { forbidden, Refused, signedIn } from './http';
import { readRange } from './listings';
import { host, unavailable } from './payments';
import { PaymentProvider } from './provider';
import { Line } from './stays';

const startOf = (date: string) => Date.parse(`${date}T00:00:00Z`);

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The tourist tax a booking's lines collected for the city (request 5's external line). */
const taxOf = (lines: string) =>
  (JSON.parse(lines) as Line[]).filter(line => line.for === 'external').reduce((sum, line) => sum + line.amount, 0);

/** What hosts and administrators read of the money (requests 35, 37, 38 and later). */
export function reportRoutes(
  app: FastifyInstance,
  db: Database,
  { provider, adminEmails }: { provider: PaymentProvider; adminEmails: string[] },
) {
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

  /**
   * The tourist tax of the host's bookings paid through the provider that check in in the month, per
   * city (request 38): a cancelled one counts what was not refunded of its tax, the cancellation's
   * refund giving the tax back first, since it always refunds the tax whole (request 8).
   */
  app.get('/hosts/me/tourist-tax', async request => {
    const caller = await host(db, request);
    const { month } = request.query as Record<string, string | undefined>;
    if (!month || !MONTH.test(month)) throw new Refused(400, 'invalid-month');
    const bookings = await all(
      db,
      `SELECT b.id, b.lines, l.city,
         (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r WHERE r.booking_id = b.id AND r.kind = 'cancellation'
           AND r.status = 'refunded') AS refunded
       FROM bookings b JOIN listings l ON l.id = b.listing_id
       WHERE b.host_id = ? AND b.payment_id IS NOT NULL AND b.status != 'lapsed' AND b.check_in >= ? AND b.check_in < ?`,
      caller.id,
      `${month}-01`,
      `${month}-32`,
    );
    const collected = new Map<string, number>();
    for (const booking of bookings) {
      const tax = taxOf(String(booking.lines));
      const kept = tax - Math.min(tax, Number(booking.refunded));
      const city = String(booking.city);
      collected.set(city, (collected.get(city) ?? 0) + kept);
    }
    return [...collected]
      .filter(([, amount]) => amount > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([city, amount]) => ({ city, collected: amount }));
  });

  /**
   * A day's reconciliation, for an administrator (request 37): the provider's transactions of the day
   * and OpenStay's own record of the money it saw move that day, matched by type and reference, the
   * amounts of each pair added up on each side.
   */
  app.get('/admin/reconciliation', async request => {
    const caller = await signedIn(db, request);
    if (!adminEmails.includes(caller.email.toLowerCase())) throw forbidden('not-an-administrator');
    const { date } = request.query as Record<string, string | undefined>;
    if (!isDate(date)) throw new Refused(400, 'invalid-date');
    const answer = await provider.get(`/transactions?date=${date}`);
    if (answer.status !== 200 || !Array.isArray(answer.body)) throw unavailable(provider);
    const sums = new Map<
      string,
      { type: string; reference: string; provider: number | null; openstay: number | null }
    >();
    const add = (type: string, reference: string, side: 'provider' | 'openstay', amount: number) => {
      const key = JSON.stringify([type, reference]);
      const pair = sums.get(key) ?? { type, reference, provider: null, openstay: null };
      pair[side] = (pair[side] ?? 0) + amount;
      sums.set(key, pair);
    };
    for (const each of answer.body as Record<string, unknown>[])
      add(String(each.type), String(each.reference), 'provider', Number(each.amount));
    const start = Date.parse(`${date}T00:00:00Z`);
    for (const each of await all(
      db,
      'SELECT type, reference, amount FROM ledger WHERE at >= ? AND at < ?',
      start,
      start + 86_400_000,
    ))
      add(String(each.type), String(each.reference), 'openstay', Number(each.amount));
    const pairs = [...sums.values()];
    const agree = (pair: (typeof pairs)[number]) => pair.provider !== null && pair.provider === pair.openstay;
    return {
      date,
      matched: pairs.filter(agree).length,
      mismatches: pairs
        .filter(pair => !agree(pair))
        .sort((a, b) => (a.type + a.reference < b.type + b.reference ? -1 : 1)),
    };
  });

  /**
   * A host's year, month by month (request 48): what was charged, the fees, what was refunded and what
   * was paid out, by when the provider said each happened, as on the statement.
   */
  app.get('/hosts/me/earnings', async request => {
    const caller = await host(db, request);
    const { year } = request.query as Record<string, string | undefined>;
    if (!year || !/^\d{4}$/.test(year)) throw new Refused(400, 'invalid-year');
    const lines = await all(
      db,
      `SELECT type, amount, at FROM ledger WHERE host_id = ? AND at >= ? AND at < ?
         AND type IN ('charge', 'fee', 'refund', 'payout') ORDER BY at, seq`,
      caller.id,
      Date.UTC(Number(year), 0, 1),
      Date.UTC(Number(year) + 1, 0, 1),
    );
    const months = new Map<
      string,
      { month: string; charged: number; fees: number; refunded: number; paidOut: number }
    >();
    const field = { charge: 'charged', fee: 'fees', refund: 'refunded', payout: 'paidOut' } as const;
    for (const line of lines) {
      const month = iso(Number(line.at)).slice(0, 7);
      const sums = months.get(month) ?? { month, charged: 0, fees: 0, refunded: 0, paidOut: 0 };
      sums[field[String(line.type) as keyof typeof field]] += Math.abs(Number(line.amount));
      months.set(month, sums);
    }
    return [...months.values()];
  });

  /** A traveller's receipts, the most recent first (request 46). */
  app.get('/receipts/mine', async request => {
    const caller = await signedIn(db, request);
    return (await all(db, 'SELECT * FROM receipts WHERE traveller_id = ? ORDER BY number DESC', caller.id)).map(
      receipt => ({
        number: Number(receipt.number),
        kind: receipt.kind,
        bookingId: receipt.booking_id,
        amount: Number(receipt.amount),
        at: iso(Number(receipt.at)),
      }),
    );
  });
}
