import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PostgresProviderFees } from './PostgresProviderFees';

describe('The provider fees kept at Port Ouvert’s clock (feature 82, ADR 83)', () => {
  let database: PostgresDatabase;
  let fees: PostgresProviderFees;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    fees = new PostgresProviderFees(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('sums the fees whose moment is in the window, each fact once, whatever the webhook carried', async () => {
    await fees.record({
      fact: 'provider-fee:pay_1',
      kind: 'booking',
      took: 9000,
      fee: 300,
      at: '2026-10-05T10:00:00.000Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_1',
      kind: 'booking',
      took: 9000,
      fee: 300,
      at: '2026-10-05T10:00:00.000Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_2',
      kind: 'donation',
      took: 1000,
      fee: 45,
      at: '2026-10-31T23:59:59.999Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_3',
      kind: 'booking',
      took: 9000,
      fee: 900,
      at: '2026-11-01T00:00:00.000Z',
    });
    await fees.record({
      fact: 'provider-fee:pay_4',
      kind: 'booking',
      took: 9000,
      fee: 80,
      at: '2026-09-30T23:59:59.999Z',
    });

    expect(await fees.totalBetween('2026-10-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')).toBe(345);
  });

  it('is 0 in a window with no fee', async () => {
    expect(await fees.totalBetween('2001-01-01T00:00:00.000Z', '2001-02-01T00:00:00.000Z')).toBe(0);
  });
});
