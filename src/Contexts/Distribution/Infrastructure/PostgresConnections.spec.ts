import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';

import { PostgresConnections } from './PostgresConnections';

const AT = new Date('2027-03-01T10:00:00.000Z');
const typeOf = (error: unknown) => (error as { type?: string }).type;

const connection = (establishmentId: string, propertyId = 'prop-1') =>
  Connection.connect({
    establishment: { id: establishmentId, organisationId: `org-${establishmentId}` },
    by: { id: new Id('owner'), permission: 'owner' },
    channel: 'channex',
    propertyId,
    at: AT,
  }).data as Connection;

describe('PostgresConnections: one live connection per property (ADR 156)', () => {
  let database: PostgresDatabase;
  let connections: PostgresConnections;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    connections = new PostgresConnections(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('refuses, by name, a second establishment connected to a property another connected meanwhile', async () => {
    expect((await connections.save(connection('est-1'))).isSuccess()).toBe(true);
    const racing = await connections.save(connection('est-2'));
    expect(typeOf(racing.error)).toBe('PropertyAlreadyConnected');
    expect((await connections.findByProperty('channex', 'prop-1'))?.establishmentId).toBe('est-1');
  });

  it('lets a property be connected again once its connection is disconnected', async () => {
    expect((await connections.save(connection('est-1'))).isSuccess()).toBe(true);
    const first = (await connections.findByEstablishment('est-1'))!;
    first.disconnect({ id: new Id('owner'), permission: 'owner' }, AT);
    expect((await connections.save(first)).isSuccess()).toBe(true);
    expect((await connections.save(connection('est-2'))).isSuccess()).toBe(true);
  });
});
