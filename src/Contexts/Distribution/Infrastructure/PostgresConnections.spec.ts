import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { migrateAsAnEarlierVersion, openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';

import { PostgresConnections } from './PostgresConnections';

const AT = new Date('2027-03-01T10:00:00.000Z');
const owner = { id: new Id('owner'), permission: 'owner' as const };
const codeOf = (n: number) => `${n}`.padStart(40, 'e');

const connection = (establishmentId: string, hotelCode: string, propertyId = 'prop-1') =>
  Connection.connect({
    establishment: { id: establishmentId, organisationId: `org-${establishmentId}` },
    by: owner,
    channel: 'channex',
    propertyId,
    hotelCode,
    at: AT,
  }).data as Connection;

describe('PostgresConnections: a connection is found by its hotel code (ADR 162)', () => {
  let database: PostgresDatabase;
  let connections: PostgresConnections;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    connections = new PostgresConnections(database);
    await migrateAsAnEarlierVersion(database);
  });
  afterEach(() => database.close());

  it("keeps two establishments that name one property, each found by its own code: the property's id reserves nothing", async () => {
    expect((await connections.save(connection('est-1', codeOf(1)))).isSuccess()).toBe(true);
    expect((await connections.save(connection('est-2', codeOf(2)))).isSuccess()).toBe(true);
    expect((await connections.findByHotelCode('channex', codeOf(1)))?.establishmentId).toBe('est-1');
    expect((await connections.findByHotelCode('channex', codeOf(2)))?.establishmentId).toBe('est-2');
    expect(await connections.findByHotelCode('channex', 'prop-1')).toBeNull();
  });

  it('keeps the pending state, the code and its proof', async () => {
    expect((await connections.save(connection('est-1', codeOf(1)))).isSuccess()).toBe(true);
    const kept = (await connections.findByEstablishment('est-1'))!;
    expect(kept.status).toBe('pending');
    expect(kept.hotelCode).toBe(codeOf(1));
    kept.receive({ requestId: 'r-1', hotelCode: codeOf(1), sentAt: null, changes: [] }, AT, new Map());
    expect((await connections.save(kept)).isSuccess()).toBe(true);
    expect((await connections.findByHotelCode('channex', codeOf(1)))?.status).toBe('connected');
  });

  it('gives a row kept before the hotel codes its property id as its code, the one its host entered in the channel manager', async () => {
    await database.run(
      `INSERT INTO channel_connections (id, establishment_id, organisation_id, channel, property_id, hotel_code, status,
         connected_at, mappings_json, applied_json, request_ids_json, activity_json, version)
       VALUES ('c-old', 'est-old', 'org-old', 'channex', 'legacy-prop', NULL, 'connected', ?, '[]', '{}', '[]', '[]', 1)`,
      AT.toISOString(),
    );
    await migrateAsAnEarlierVersion(database);
    const kept = await connections.findByHotelCode('channex', 'legacy-prop');
    expect(kept?.establishmentId).toBe('est-old');
    expect(kept?.status).toBe('connected');
  });
});
