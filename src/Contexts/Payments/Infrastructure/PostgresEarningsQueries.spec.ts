import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { StatementEntry } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { EarningsYear } from '@Contexts/Payments/Domain/Earnings/EarningsYear';

import { PostgresEarningsQueries } from './PostgresEarningsQueries';
import { PostgresStatementLedger } from './PostgresStatementLedger';

function year(raw: string): EarningsYear {
  const result = EarningsYear.create(raw);
  if (result.isFailure()) throw new Error(`${raw} should be a year`);
  return result.data;
}

function line(
  overrides: Partial<StatementEntry> & Pick<StatementEntry, 'fact' | 'type' | 'amount' | 'at'>,
): StatementEntry {
  return { hostId: 'host-1', bookingId: 'booking-1', currency: 'EUR', ...overrides };
}

describe('The earnings of a host by month, summed from the ledger (ADR 50)', () => {
  let database: PostgresDatabase;
  let ledger: PostgresStatementLedger;
  let queries: PostgresEarningsQueries;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    ledger = new PostgresStatementLedger(database);
    queries = new PostgresEarningsQueries(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('gives, for each month with a line and in order, what was charged, the fees, the refunds and the payouts as magnitudes', async () => {
    await ledger.record([
      line({ fact: 'charge:p1', type: 'charge', amount: 10000, at: '2026-03-10T09:00:00.000Z' }),
      line({ fact: 'fee:p1', type: 'fee', amount: -300, at: '2026-03-10T09:00:00.000Z' }),
      line({ fact: 'charge:p2', type: 'charge', amount: 5000, at: '2026-03-20T09:00:00.000Z' }),
      line({ fact: 'refund:r1', type: 'refund', amount: -2000, at: '2026-03-25T09:00:00.000Z' }),
      line({ fact: 'payout:po1:b1', type: 'payout', amount: -12000, at: '2026-03-31T18:00:00.000Z' }),
      line({ fact: 'charge:p3', type: 'charge', amount: 7000, at: '2026-01-05T09:00:00.000Z' }),
    ]);

    expect(await queries.findEarningsByMonth('host-1', year('2026'), 'EUR')).toEqual([
      { month: '2026-01', currency: 'EUR', charged: 7000, fees: 0, refunded: 0, paidOut: 0 },
      { month: '2026-03', currency: 'EUR', charged: 15000, fees: 300, refunded: 2000, paidOut: 12000 },
    ]);
  });

  it('counts a lost dispute with the refunds, so the four amounts of a month reconcile to its ledger movement', async () => {
    await ledger.record([
      line({ fact: 'charge:p1', type: 'charge', amount: 10000, at: '2026-06-01T09:00:00.000Z' }),
      line({ fact: 'refund:r1', type: 'refund', amount: -1000, at: '2026-06-02T09:00:00.000Z' }),
      line({ fact: 'dispute:d1', type: 'dispute', amount: -4000, at: '2026-06-03T09:00:00.000Z' }),
    ]);

    const [june] = await queries.findEarningsByMonth('host-1', year('2026'), 'EUR');
    expect(june).toEqual({ month: '2026-06', currency: 'EUR', charged: 10000, fees: 0, refunded: 5000, paidOut: 0 });
  });

  it('reads the month of the instant the provider said a line happened, in UTC, and the year up to its last instant', async () => {
    await ledger.record([
      line({ fact: 'charge:a', type: 'charge', amount: 100, at: '2026-02-28T23:59:59.999Z' }),
      line({ fact: 'charge:b', type: 'charge', amount: 200, at: '2026-12-31T23:59:59.999Z' }),
      line({ fact: 'charge:c', type: 'charge', amount: 400, at: '2027-01-01T00:00:00.000Z' }),
      line({ fact: 'charge:d', type: 'charge', amount: 800, at: '2025-12-31T23:59:59.999Z' }),
    ]);

    expect(await queries.findEarningsByMonth('host-1', year('2026'), 'EUR')).toEqual([
      { month: '2026-02', currency: 'EUR', charged: 100, fees: 0, refunded: 0, paidOut: 0 },
      { month: '2026-12', currency: 'EUR', charged: 200, fees: 0, refunded: 0, paidOut: 0 },
    ]);
  });

  it('reads only the signed-in host’s lines', async () => {
    await ledger.record([
      line({ fact: 'charge:mine', type: 'charge', amount: 100, at: '2026-04-01T09:00:00.000Z' }),
      line({ fact: 'charge:theirs', type: 'charge', amount: 900, at: '2026-04-01T09:00:00.000Z', hostId: 'host-2' }),
    ]);

    expect(await queries.findEarningsByMonth('host-1', year('2026'), 'EUR')).toEqual([
      { month: '2026-04', currency: 'EUR', charged: 100, fees: 0, refunded: 0, paidOut: 0 },
    ]);
  });

  it('counts the lines of the currency asked, and never adds a line of another currency to it (ADR 88)', async () => {
    await ledger.record([
      line({ fact: 'charge:eur', type: 'charge', amount: 100, at: '2026-05-01T09:00:00.000Z' }),
      line({ fact: 'charge:gbp', type: 'charge', amount: 900, at: '2026-05-02T09:00:00.000Z', currency: 'GBP' }),
      line({ fact: 'payout:po:b', type: 'payout', amount: -900, at: '2026-05-03T09:00:00.000Z', currency: 'GBP' }),
    ]);

    expect(await queries.findEarningsByMonth('host-1', year('2026'), 'EUR')).toEqual([
      { month: '2026-05', currency: 'EUR', charged: 100, fees: 0, refunded: 0, paidOut: 0 },
    ]);
    expect(await queries.findEarningsByMonth('host-1', year('2026'), 'GBP')).toEqual([
      { month: '2026-05', currency: 'GBP', charged: 900, fees: 0, refunded: 0, paidOut: 900 },
    ]);
    expect(await queries.findEarningsByMonth('host-1', year('2026'), 'JPY')).toEqual([]);
  });

  it('gives nothing for a year in which the host has no line', async () => {
    expect(await queries.findEarningsByMonth('host-1', year('2030'), 'EUR')).toEqual([]);
  });
});
