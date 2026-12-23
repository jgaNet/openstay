import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { oneAfterTheOther } from '@Architecture/Infrastructure/Postgres/races.testing';

import { PostgresActingSessions } from './PostgresActingSessions';
import { PostgresOrganisationQueries } from './PostgresOrganisationQueries';
import { PostgresOrganisations } from './PostgresOrganisations';
import { PostgresTerms } from './PostgresTerms';

/**
 * The checks of ADR 214, I12, that the Accounts context answers, held with locks on resources (ADR 217): who manages for an
 * organisation, an administrator's open session, and the version of the terms in force.
 */
describe('The locks of the accounts (ADR 217)', () => {
  let database: PostgresDatabase;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
  });
  afterEach(() => database.close());

  it('I12: a member added or removed waits for a manager’s decision read from the organisation, and the reverse', async () => {
    const organisations = new PostgresOrganisations(database);
    const queries = new PostgresOrganisationQueries(database);
    await database.migrate();

    expect(
      (
        await oneAfterTheOther(
          database,
          () => queries.findRecord('org_1'),
          () => organisations.findById('org_1'),
        )
      ).waited,
    ).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => organisations.findById('org_1'),
          () => queries.findPermission('org_1', 'account_1'),
        )
      ).waited,
    ).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => queries.findRecord('org_1'),
          () => queries.findRecord('org_2'),
        )
      ).waited,
    ).toBe(false);
  });

  it('I12: two sessions an administrator starts at once are decided one after the other', async () => {
    const sessions = new PostgresActingSessions(database);
    await database.migrate();
    const at = new Date('2027-01-04T08:00:00Z');

    expect(
      (
        await oneAfterTheOther(
          database,
          () => sessions.findOpenOf('admin_1', at),
          () => sessions.findOpenOf('admin_1', at),
        )
      ).waited,
    ).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => sessions.findOpenOf('admin_1', at),
          () => sessions.findOpenOf('admin_2', at),
        )
      ).waited,
    ).toBe(false);
  });

  it('I12: two publications of the terms are decided one after the other, and an acceptance waits for neither', async () => {
    const terms = new PostgresTerms(database);
    await database.migrate();
    const at = new Date('2027-01-04T08:00:00Z');

    expect(
      (
        await oneAfterTheOther(
          database,
          () => terms.findByVersion('2027-01'),
          () => terms.findByVersion('2027-02'),
        )
      ).waited,
    ).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => terms.findByVersion('2027-01'),
          () => terms.findInForce(at),
        )
      ).waited,
    ).toBe(false);
  });
});
