import { ExecutionContext } from '@Architecture/Application';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  RoomTypeTranslatedIntegrationEvent,
  RoomTypeTranslatedPayload,
  UnitsAddedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';

import { RoomTypeTranslatedIntegrationEventHandler } from './RoomTypeTranslatedIntegrationEventHandler';
import { UnitsAddedIntegrationEventHandler } from './UnitsAddedIntegrationEventHandler';

/**
 * Listings' reaction to a room type written in a language (the hotel-translations storm, ADR 126): each unit is written in it as its
 * host would translate it (ListingTranslated), its own text when it is the unit's default language; a unit gone or archived is skipped,
 * one that already reads the text records nothing; and a unit drafted afterwards takes every translation the type has.
 */
const NOW = new Date('2026-12-07T10:00:00.000Z');
let database: PostgresDatabase;
let listings: PostgresListings;
let queries: PostgresListingQueries;
beforeEach(async () => {
  database = await openEphemeralDatabase();
  listings = new PostgresListings(database, () => new Date('2026-12-17T10:00:00.000Z'));
  queries = new PostgresListingQueries(database);
  await database.migrate();
});
afterEach(() => database.close());

function context() {
  const published: { name: string }[] = [];
  const ctx = {
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}

/** Units of a type written in French, "Chambre double", drafted as Hotels' UnitsAdded drafts them, with the type's translations. */
async function units(unitIds: string[], translations: { language: string; name: string; description: string }[] = []) {
  const drafted = await new UnitsAddedIntegrationEventHandler(
    listings,
    { registrationOf: async () => ({ required: false, pattern: null }) },
    { of: async () => ({ current: 'v1', accepted: 'v1' }) },
    () => NOW,
    { zoneAt: async () => null },
    { languageOf: async () => 'en' } as unknown as IHosts,
  ).execute(
    UnitsAddedIntegrationEvent.set({
      roomTypeId: 'type-1',
      establishmentId: 'est-1',
      organisationId: 'org-1',
      hostId: 'owner-1',
      addedBy: 'owner-1',
      unitIds,
      title: 'Chambre double',
      description: 'Vue sur la Loire',
      language: 'fr',
      translations,
      capacity: 2,
      nightlyPrice: 8900,
      currency: 'EUR',
      city: 'Nantes',
      country: 'FR',
      at: NOW.toISOString(),
    }),
    context().ctx,
  );
  expect(drafted.isSuccess()).toBe(true);
}

const translated = (overrides: Partial<RoomTypeTranslatedPayload> = {}) =>
  RoomTypeTranslatedIntegrationEvent.set({
    roomTypeId: 'type-1',
    unitIds: ['unit-1', 'unit-2'],
    language: 'en',
    name: 'Double room, Loire view',
    description: 'A large bed, two windows on the river',
    at: NOW.toISOString(),
    ...overrides,
  });

describe('RoomTypeTranslatedIntegrationEventHandler (Hotels → Listings)', () => {
  const reaction = () => new RoomTypeTranslatedIntegrationEventHandler(listings);

  it('writes each unit in the language as its host would, once however often it is told', async () => {
    await units(['unit-1', 'unit-2']);
    const first = context();
    expect((await reaction().execute(translated(), first.ctx)).isSuccess()).toBe(true);
    expect(first.published.map(each => each.name)).toEqual(['ListingTranslatedEvent', 'ListingTranslatedEvent']);
    expect(await queries.findTranslations('unit-1')).toEqual([
      { language: 'en', title: 'Double room, Loire view', description: 'A large bed, two windows on the river' },
      { language: 'fr', title: 'Chambre double', description: 'Vue sur la Loire' },
    ]);
    expect(await queries.findView('unit-2', 'en-GB')).toMatchObject({
      title: 'Double room, Loire view',
      language: 'en',
    });

    const again = context();
    expect((await reaction().execute(translated(), again.ctx)).isSuccess()).toBe(true);
    expect(again.published).toEqual([]);
  });

  it('takes a text in the unit’s own language as its own, and skips a unit that is not there', async () => {
    await units(['unit-1']);
    const { ctx } = context();
    await reaction().execute(
      translated({
        unitIds: ['unit-1', 'gone'],
        language: 'fr',
        name: 'Chambre double, vue',
        description: 'Sur le fleuve',
      }),
      ctx,
    );
    expect(await queries.findView('unit-1')).toMatchObject({
      title: 'Chambre double, vue',
      description: 'Sur le fleuve',
      defaultLanguage: 'fr',
    });
    expect((await queries.findTranslations('unit-1')).map(each => each.language)).toEqual(['fr']);
  });

  it('drafts a unit added afterwards with every translation of its type', async () => {
    await units(['unit-3'], [{ language: 'en', name: 'Double room', description: 'River view' }]);
    expect(await queries.findTranslations('unit-3')).toEqual([
      { language: 'en', title: 'Double room', description: 'River view' },
      { language: 'fr', title: 'Chambre double', description: 'Vue sur la Loire' },
    ]);
  });

  it('fails the reaction on a language Listings cannot hold', async () => {
    await units(['unit-1']);
    expect((await reaction().execute(translated({ language: 'anglais' }), context().ctx)).error?.type).toBe(
      'InvalidLanguage',
    );
  });
});
