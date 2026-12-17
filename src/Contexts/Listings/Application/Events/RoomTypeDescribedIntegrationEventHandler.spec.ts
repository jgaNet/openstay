import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  RoomTypeDescribedIntegrationEvent,
  RoomTypeDescribedPayload,
  UnitsAddedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { Language } from '@Contexts/Listings/Domain/Listing/Language';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { CancellationPolicy, ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingTranslation } from '@Contexts/Listings/Domain/Listing/ListingTranslation';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';

import { RoomTypeDescribedIntegrationEventHandler } from './RoomTypeDescribedIntegrationEventHandler';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { UnitsAddedIntegrationEventHandler } from './UnitsAddedIntegrationEventHandler';

/** No zone is found where a unit is placed: the unit keeps its country's. */
const NO_ZONE = { zoneAt: async (): Promise<string | null> => null };

/**
 * Listings' reaction to a room type described again (the room-type-description storm): each unit is described as its host would
 * describe it (ListingDescribed: the type's name as its title, the type's capacity, its own city, price, fee and policy kept) and
 * written in its default language (ListingTranslated: the type's name and description); a unit gone or archived is skipped, and one
 * whose words already are the type's records nothing, so the same fact delivered twice changes nothing.
 */
const NOW = new Date('2026-11-30T10:00:00.000Z');
const HOST = { id: new Id('owner-1'), managesOrganisation: false };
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

/** A context with no unit of work: what the reaction records goes to the bus once it has succeeded, and is kept here. */
function context() {
  const published: { name: string }[] = [];
  const ctx = {
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}
const names = (published: { name: string }[]) => published.map(each => each.name).sort();

/** Units of a type named "Double room", "A river view", for two guests at 90.00, drafted as Hotels' UnitsAdded drafts them. */
async function units(...unitIds: string[]): Promise<void> {
  const drafted = await new UnitsAddedIntegrationEventHandler(
    listings,
    { registrationOf: async () => ({ required: false, pattern: null }) },
    { of: async () => ({ current: 'v1', accepted: 'v1' }) },
    () => NOW,
    NO_ZONE,
    { languageOf: async () => 'en' } as unknown as IHosts,
  ).execute(
    UnitsAddedIntegrationEvent.set({
      roomTypeId: 'type-1',
      establishmentId: 'est-1',
      organisationId: 'org-1',
      hostId: 'owner-1',
      addedBy: 'owner-1',
      unitIds,
      title: 'Double room',
      description: 'A river view',
      capacity: 2,
      nightlyPrice: 9000,
      currency: 'EUR',
      city: 'Porto',
      country: 'PT',
      at: NOW.toISOString(),
    }),
    context().ctx,
  );
  expect(drafted.isSuccess()).toBe(true);
}

const described = (overrides: Partial<RoomTypeDescribedPayload> = {}) =>
  RoomTypeDescribedIntegrationEvent.set({
    roomTypeId: 'type-1',
    establishmentId: 'est-1',
    unitIds: ['unit-1', 'unit-2'],
    name: 'Twin room',
    description: 'Two beds, a river view',
    capacity: 3,
    ...overrides,
  });

describe('RoomTypeDescribedIntegrationEventHandler (Hotels → Listings)', () => {
  const reaction = () => new RoomTypeDescribedIntegrationEventHandler(listings);

  it('describes and writes each unit as its host would, keeping what the type does not decide, once however often it is told', async () => {
    await units('unit-1', 'unit-2');
    // The host of unit-2 changed what the type does not decide: its price, its cleaning fee and its policy stay its own.
    const own = (await listings.findById('unit-2')) as Listing;
    const changed = ListingDescription.create({
      title: 'Double room',
      city: 'Porto',
      capacity: 2,
      nightlyPrice: 12000,
      cleaningFee: 2500,
      cancellationPolicy: CancellationPolicy.STRICT,
    });
    expect(own.describe(HOST, changed.data as ListingDescription).isSuccess()).toBe(true);
    await listings.save(own);

    const first = context();
    expect((await reaction().execute(described(), first.ctx)).isSuccess()).toBe(true);
    expect(names(first.published)).toEqual([
      'ListingDescribedEvent',
      'ListingDescribedEvent',
      'ListingTranslatedEvent',
      'ListingTranslatedEvent',
    ]);
    expect(await queries.findView('unit-1')).toMatchObject({
      title: 'Twin room',
      description: 'Two beds, a river view',
      capacity: 3,
      city: 'Porto',
      nightlyPrice: 9000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    });
    expect(await queries.findView('unit-2')).toMatchObject({
      title: 'Twin room',
      description: 'Two beds, a river view',
      capacity: 3,
      city: 'Porto',
      nightlyPrice: 12000,
      cleaningFee: 2500,
      cancellationPolicy: 'strict',
    });

    const twice = context();
    expect((await reaction().execute(described(), twice.ctx)).isSuccess()).toBe(true);
    expect(twice.published).toEqual([]);
  });

  it('skips a unit that is not there or is archived', async () => {
    await units('unit-1', 'unit-2');
    const archived = (await listings.findById('unit-2')) as Listing;
    archived.archive(HOST);
    await listings.save(archived);

    const told = context();
    expect((await reaction().execute(described({ unitIds: ['gone', 'unit-2', 'unit-1'] }), told.ctx)).isSuccess()).toBe(
      true,
    );
    expect(names(told.published)).toEqual(['ListingDescribedEvent', 'ListingTranslatedEvent']);
    expect(await queries.findView('unit-2')).toMatchObject({ title: 'Double room', capacity: 2 });
    expect(await queries.findView('gone')).toBeNull();
  });

  it('records nothing for a unit whose words already are the type’s, and only what differs for one that differs in part', async () => {
    await units('unit-1');
    const same = context();
    await reaction().execute(
      described({ unitIds: ['unit-1'], name: 'Double room', description: 'A river view', capacity: 2 }),
      same.ctx,
    );
    expect(same.published).toEqual([]);

    const capacity = context();
    await reaction().execute(
      described({ unitIds: ['unit-1'], name: 'Double room', description: 'A river view', capacity: 4 }),
      capacity.ctx,
    );
    expect(names(capacity.published)).toEqual(['ListingDescribedEvent']);

    const text = context();
    await reaction().execute(
      described({ unitIds: ['unit-1'], name: 'Double room', description: '', capacity: 4 }),
      text.ctx,
    );
    expect(names(text.published)).toEqual(['ListingTranslatedEvent']);
    expect(await queries.findView('unit-1')).toMatchObject({ title: 'Double room', description: '', capacity: 4 });
  });

  it('writes the type’s words in the unit’s default language, whichever its host made it', async () => {
    await units('unit-1');
    const unit = (await listings.findById('unit-1')) as Listing;
    const french = Language.create('fr').data as Language;
    const text = ListingTranslation.create({
      language: french,
      title: 'Chambre double',
      description: 'Vue sur le fleuve',
    });
    expect(unit.translate(HOST, text.data as ListingTranslation).isSuccess()).toBe(true);
    expect(unit.setDefaultLanguage(HOST, french).isSuccess()).toBe(true);
    await listings.save(unit);

    await reaction().execute(described({ unitIds: ['unit-1'] }), context().ctx);
    const after = (await listings.findById('unit-1')) as Listing;
    expect(after.defaultLanguage.tag).toBe('fr');
    expect(after.description.value.title).toBe('Twin room');
    expect(after.descriptionText).toBe('Two beds, a river view');
    expect(after.translations.map(each => [each.language.tag, each.title])).toEqual([['en', 'Double room']]);
  });
});
