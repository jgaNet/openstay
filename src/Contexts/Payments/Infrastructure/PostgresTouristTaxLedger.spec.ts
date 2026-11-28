import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { TouristTaxEntry } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';
import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

import { PostgresTouristTaxLedger } from './PostgresTouristTaxLedger';
import { PostgresTouristTaxQueries } from './PostgresTouristTaxQueries';

function month(raw: string): TouristTaxMonth {
  const result = TouristTaxMonth.create(raw);
  if (result.isFailure()) throw new Error(`${raw} should be a month`);
  return result.data;
}

function entry(overrides: Partial<TouristTaxEntry> & Pick<TouristTaxEntry, 'paymentId'>): TouristTaxEntry {
  return {
    bookingId: `booking-of-${overrides.paymentId}`,
    hostId: 'host-1',
    city: 'Porto',
    checkIn: '2031-03-10',
    tax: 1000,
    refunded: 0,
    collected: true,
    ...overrides,
  };
}

describe('The tourist tax ledger, read per host, city and month (ADR 42)', () => {
  let database: PostgresDatabase;
  let ledger: PostgresTouristTaxLedger;
  let queries: PostgresTouristTaxQueries;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    ledger = new PostgresTouristTaxLedger(database);
    queries = new PostgresTouristTaxQueries(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('sums what a host collected for each city in the month, cities in alphabetical order', async () => {
    await ledger.record(entry({ paymentId: 'pay-1', city: 'Porto', tax: 2000 }));
    await ledger.record(entry({ paymentId: 'pay-2', city: 'porto', tax: 500 }));
    await ledger.record(entry({ paymentId: 'pay-3', city: 'Braga', tax: 500 }));

    expect(await queries.collectedByCity('host-1', month('2031-03'))).toEqual([
      { city: 'Braga', currency: 'EUR', collected: 500 },
      { city: 'Porto', currency: 'EUR', collected: 2000 },
      { city: 'porto', currency: 'EUR', collected: 500 },
    ]);
  });

  it("counts only the stays that check in during the month, and only the host's own", async () => {
    await ledger.record(entry({ paymentId: 'pay-1', checkIn: '2031-03-01', tax: 100 }));
    await ledger.record(entry({ paymentId: 'pay-2', checkIn: '2031-03-31', tax: 200 }));
    await ledger.record(entry({ paymentId: 'pay-3', checkIn: '2031-04-01', tax: 400 }));
    await ledger.record(entry({ paymentId: 'pay-4', checkIn: '2031-02-28', tax: 800 }));
    await ledger.record(entry({ paymentId: 'pay-5', hostId: 'host-2', tax: 1600 }));

    expect(await queries.collectedByCity('host-1', month('2031-03'))).toEqual([
      { city: 'Porto', currency: 'EUR', collected: 300 },
    ]);
  });

  it('takes off what was refunded of the tax, and leaves out a city whose tax was all refunded', async () => {
    await ledger.record(entry({ paymentId: 'pay-1', city: 'Porto', tax: 1000 }));
    await ledger.record(entry({ paymentId: 'pay-2', city: 'Braga', tax: 1000, refunded: 1000 }));

    expect(await queries.collectedByCity('host-1', month('2031-03'))).toEqual([
      { city: 'Porto', currency: 'EUR', collected: 1000 },
    ]);
  });

  it('moves the refunded part of a payment with each confirmed refund, and keeps one row per payment', async () => {
    await ledger.record(entry({ paymentId: 'pay-1', tax: 1000 }));
    await ledger.record(entry({ paymentId: 'pay-1', tax: 1000, refunded: 400 }));
    await ledger.record(entry({ paymentId: 'pay-1', tax: 1000, refunded: 1000 }));

    expect(await queries.collectedByCity('host-1', month('2031-03'))).toEqual([]);
  });

  it('never counts a payment that was not collected, and moves no row for it', async () => {
    await ledger.record(entry({ paymentId: 'pay-1', tax: 1000, refunded: 1000, collected: false }));

    expect(await queries.collectedByCity('host-1', month('2031-03'))).toEqual([]);
    expect(await database.get('SELECT COUNT(*) AS n FROM tourist_tax_collected')).toEqual({ n: 0 });
  });
});
