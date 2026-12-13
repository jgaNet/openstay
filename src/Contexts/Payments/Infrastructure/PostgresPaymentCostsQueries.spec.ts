import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PostgresDirectPayments } from './PostgresDirectPayments';
import { PostgresPaymentCostsQueries } from './PostgresPaymentCostsQueries';
import { PostgresProviderFees } from './PostgresProviderFees';

const FROM = '2026-10-01T00:00:00.000Z';
const TO = '2026-11-01T00:00:00.000Z';

describe('The payment costs of a month, read from the ledgers at Port Ouvert’s clock (feature 83, ADR 84)', () => {
  let database: PostgresDatabase;
  let fees: PostgresProviderFees;
  let direct: PostgresDirectPayments;
  let queries: PostgresPaymentCostsQueries;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    fees = new PostgresProviderFees(database);
    direct = new PostgresDirectPayments(database);
    queries = new PostgresPaymentCostsQueries(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('counts each kind of payment that succeeded in the window, zero fees included, once per fact', async () => {
    await fees.record({
      fact: 'provider-fee:pay_1',
      kind: 'booking',
      took: 19000,
      fee: 600,
      at: '2026-10-05T10:00:00.000Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_1',
      kind: 'booking',
      took: 19000,
      fee: 600,
      at: '2026-10-05T10:00:00.000Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_2',
      kind: 'booking',
      took: 8000,
      fee: 0,
      at: '2026-10-06T10:00:00.000Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_3',
      kind: 'donation',
      took: 2500,
      fee: 90,
      at: '2026-10-31T23:59:59.999Z',
    });
    // Outside the window: the first instant of the next month, and the last of the previous one.
    await fees.record({
      fact: 'provider-fee:pay_4',
      kind: 'booking',
      took: 5000,
      fee: 50,
      at: '2026-11-01T00:00:00.000Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_5',
      kind: 'donation',
      took: 5000,
      fee: 50,
      at: '2026-09-30T23:59:59.999Z',
    });
    // A line written before feature 83 has no kind: it counts in no month of the payment costs.
    await database.run(
      "INSERT INTO provider_fees (fact, amount, at) VALUES ('provider-fee:old', 70, '2026-10-07T00:00:00.000Z')",
    );

    const lines = await queries.providerLinesBetween(FROM, TO, 'EUR');
    expect(lines.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: 'booking', payments: 2, amount: 27000, fees: 600, feesBorneByTraveller: 0 },
      { kind: 'donation', payments: 1, amount: 2500, fees: 90, feesBorneByTraveller: 0 },
    ]);
  });

  it('has no line for a kind with no payment in the window', async () => {
    expect(await queries.providerLinesBetween('2001-01-01T00:00:00.000Z', '2001-02-01T00:00:00.000Z', 'EUR')).toEqual(
      [],
    );
  });

  it('counts the bookings declared paid directly in the window, each booking once, at its first declaration', async () => {
    await direct.record('bk_1', 19000, '2026-10-02T09:00:00.000Z');
    await direct.record('bk_1', 19000, '2026-10-20T09:00:00.000Z');
    await direct.record('bk_2', 4000, '2026-10-30T12:00:00.000Z');
    await direct.record('bk_3', 4000, '2026-11-01T00:00:00.000Z');

    expect(await queries.directBetween(FROM, TO, 'EUR')).toEqual({ payments: 2, amount: 23000 });
    expect(await queries.directBetween('2001-01-01T00:00:00.000Z', '2001-02-01T00:00:00.000Z', 'EUR')).toEqual({
      payments: 0,
      amount: 0,
    });
  });
});
