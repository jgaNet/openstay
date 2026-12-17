import { ExecutionContext } from '@Architecture/Application';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  EstablishmentLocatedIntegrationEvent,
  UnitAttachedIntegrationEvent,
  UnitDetachedIntegrationEvent,
  UnitsAddedIntegrationEvent,
  UnitsAddedPayload,
} from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { CityRegistrationRead } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { TermsStanding } from '@Contexts/Listings/Domain/Listing/AcceptedTerms';
import { Id } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';

import { EstablishmentLocatedIntegrationEventHandler } from './EstablishmentLocatedIntegrationEventHandler';
import { UnitAttachedIntegrationEventHandler } from './UnitAttachedIntegrationEventHandler';
import { UnitDetachedIntegrationEventHandler } from './UnitDetachedIntegrationEventHandler';
import { UnitsAddedIntegrationEventHandler } from './UnitsAddedIntegrationEventHandler';

/** No zone is found where a unit is placed: the unit keeps its country's. */
const NO_ZONE = { zoneAt: async (): Promise<string | null> => null };

/**
 * Listings' anti-corruption handlers on Hotels' facts (ADR 109): a unit added is drafted on the id Hotels announced, moved into the
 * organisation, published as its host would publish it and kept out of the search; one attached is kept out of it, one detached is
 * searched again. Each holds when the same fact is delivered twice.
 */
const NOW = new Date('2026-11-30T10:00:00.000Z');
const NO_RULE: CityRegistrationRead = { required: false, pattern: null };
const ACCEPTED: TermsStanding = { current: 'v1', accepted: 'v1' };
const FILTERS = { currency: null, maxNightlyPrice: null, amenities: [], settings: [], petsAllowed: false };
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

const added = (overrides: Partial<UnitsAddedPayload> = {}) =>
  UnitsAddedIntegrationEvent.set({
    roomTypeId: 'type-1',
    establishmentId: 'est-1',
    organisationId: 'org-1',
    hostId: 'owner-1',
    addedBy: 'manager-1',
    unitIds: ['unit-1', 'unit-2'],
    title: 'Double room',
    description: 'A river view',
    capacity: 2,
    nightlyPrice: 9000,
    currency: 'EUR',
    city: 'Porto',
    country: 'PT',
    at: NOW.toISOString(),
    ...overrides,
  });

/** The account that adds the units reads in `language`. */
const readingIn = (language: string | null) => ({ languageOf: async () => language }) as unknown as IHosts;

const handler = (rule = NO_RULE, terms = ACCEPTED, asked: string[] = [], hosts = readingIn('en')) =>
  new UnitsAddedIntegrationEventHandler(
    listings,
    { registrationOf: async city => (asked.push(city), rule) },
    { of: async accountId => (asked.push(accountId), terms) },
    () => NOW,
    NO_ZONE,
    hosts,
  );

describe('UnitsAddedIntegrationEventHandler (Hotels → Listings)', () => {
  it('drafts each unit on its announced id, in the organisation, published and kept out of the search', async () => {
    const asked: string[] = [];
    const { ctx, published } = context();
    expect((await handler(NO_RULE, ACCEPTED, asked).execute(added(), ctx)).isSuccess()).toBe(true);
    expect(asked).toEqual(['Porto', 'manager-1']);

    for (const id of ['unit-1', 'unit-2']) {
      const view = await queries.findView(id);
      expect(view).toMatchObject({
        id,
        hostId: 'owner-1',
        organisationId: 'org-1',
        title: 'Double room',
        description: 'A river view',
        city: 'Porto',
        country: 'PT',
        capacity: 2,
        nightlyPrice: 9000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
        currency: 'EUR',
        status: 'published',
      });
      expect(((await listings.findById(id)) as Listing).unlisted).toBe(true);
    }
    expect(await queries.findPublished({ city: 'Porto', area: null }, 1, FILTERS)).toEqual([]);
    expect(published.map(each => each.name)).toEqual(
      expect.arrayContaining(['ListingDraftedEvent', 'ListingUnlistedEvent', 'ListingPublishedEvent']),
    );
  });

  it('writes each unit in the type’s language, or in the language of the account that added it when the type has none', async () => {
    await handler(NO_RULE, ACCEPTED, [], readingIn('en')).execute(
      added({ unitIds: ['unit-1'], title: 'Chambre double', description: 'Vue sur la Loire', language: 'fr' }),
      context().ctx,
    );
    expect(await queries.findView('unit-1')).toMatchObject({
      title: 'Chambre double',
      description: 'Vue sur la Loire',
      defaultLanguage: 'fr',
    });
    await handler(NO_RULE, ACCEPTED, [], readingIn('pt')).execute(added({ unitIds: ['unit-2'] }), context().ctx);
    expect((await queries.findView('unit-2'))?.defaultLanguage).toBe('pt');
    await handler(NO_RULE, ACCEPTED, [], readingIn(null)).execute(
      added({ unitIds: ['unit-3'], language: null }),
      context().ctx,
    );
    expect((await queries.findView('unit-3'))?.defaultLanguage).toBe('en');
  });

  it('changes nothing and records nothing when the same fact is delivered twice', async () => {
    await handler().execute(added(), context().ctx);
    const before = await queries.findView('unit-1');
    const second = context();
    expect((await handler().execute(added(), second.ctx)).isSuccess()).toBe(true);
    expect(second.published).toEqual([]);
    expect(await queries.findView('unit-1')).toEqual(before);
  });

  it('leaves a unit a draft, out of the search, when its city requires a registration number or the terms were not accepted', async () => {
    await handler({ required: true, pattern: 'AL\\d+' }).execute(added({ unitIds: ['unit-1'] }), context().ctx);
    expect((await queries.findView('unit-1'))?.status).toBe('draft');
    expect(((await listings.findById('unit-1')) as Listing).unlisted).toBe(true);

    await handler(NO_RULE, { current: 'v2', accepted: 'v1' }).execute(added({ unitIds: ['unit-2'] }), context().ctx);
    expect((await queries.findView('unit-2'))?.status).toBe('draft');
  });

  it('fails the reaction, saving nothing of it, on a unit Listings cannot hold', async () => {
    const result = await handler().execute(added({ country: 'ZZ' }), context().ctx);
    expect(result.error?.type).toBe('InvalidCountry');
    expect(await queries.findView('unit-1')).toBeNull();
  });
});

describe('UnitAttachedIntegrationEventHandler and UnitDetachedIntegrationEventHandler (Hotels → Listings)', () => {
  it('keeps an attached listing out of the search and searches a detached one again, each once however often it is told', async () => {
    await handler(NO_RULE).execute(added({ unitIds: ['flat-1'] }), context().ctx);
    const unit = (await listings.findById('flat-1')) as Listing;
    unit.relist();
    await listings.save(unit);
    const search = async () =>
      (await queries.findPublished({ city: 'Porto', area: null }, 1, FILTERS)).map(each => each.id);
    expect(await search()).toEqual(['flat-1']);

    const attach = new UnitAttachedIntegrationEventHandler(listings, NO_ZONE);
    const attached = UnitAttachedIntegrationEvent.set({
      roomTypeId: 'type-1',
      listingId: 'flat-1',
      at: NOW.toISOString(),
    });
    const first = context();
    await attach.execute(attached, first.ctx);
    const twice = context();
    await attach.execute(attached, twice.ctx);
    expect(first.published.map(each => each.name)).toEqual(['ListingUnlistedEvent']);
    expect(twice.published).toEqual([]);
    expect(await search()).toEqual([]);

    const detach = new UnitDetachedIntegrationEventHandler(listings);
    const detached = UnitDetachedIntegrationEvent.set({
      roomTypeId: 'type-1',
      listingId: 'flat-1',
      at: NOW.toISOString(),
    });
    const back = context();
    await detach.execute(detached, back.ctx);
    const again = context();
    await detach.execute(detached, again.ctx);
    expect(back.published.map(each => each.name)).toEqual(['ListingRelistedEvent']);
    expect(again.published).toEqual([]);
    expect(await search()).toEqual(['flat-1']);
    expect(
      (
        await attach.execute(
          { ...attached, payload: { ...attached.payload, listingId: 'gone' } } as UnitAttachedIntegrationEvent,
          context().ctx,
        )
      ).isSuccess(),
    ).toBe(true);
  });
});

/**
 * Listings' reactions to an establishment placed on the map (the establishment-location storm): each unit is placed at its point as its
 * host would place it (ListingLocated), on EstablishmentLocated, and on UnitsAdded and UnitAttached when they carry the point; each
 * holds when the same fact is delivered twice, and skips a listing that is not there or is archived.
 */
describe('the reactions that place a unit at its establishment’s point (Hotels → Listings)', () => {
  const PORTO = { latitude: 41.14, longitude: -8.61 };
  const names = (published: { name: string }[]) => published.map(each => each.name);
  const located = (unitIds: string[], point = PORTO) =>
    EstablishmentLocatedIntegrationEvent.set({ establishmentId: 'est-1', unitIds, ...point });

  it('places every unit EstablishmentLocated names, once however often it is told, skipping one gone or archived', async () => {
    await handler().execute(added({ unitIds: ['unit-1', 'unit-2', 'unit-3'] }), context().ctx);
    const archived = (await listings.findById('unit-3')) as Listing;
    archived.archive({ id: new Id('owner-1'), managesOrganisation: false });
    await listings.save(archived);
    const locate = new EstablishmentLocatedIntegrationEventHandler(listings, NO_ZONE);

    const first = context();
    expect((await locate.execute(located(['unit-1', 'unit-2', 'unit-3', 'gone']), first.ctx)).isSuccess()).toBe(true);
    expect(names(first.published)).toEqual(['ListingLocatedEvent', 'ListingLocatedEvent']);
    expect((await queries.findView('unit-1'))?.location).toEqual({ ...PORTO, withinMetres: 0 });
    expect((await queries.findView('unit-2'))?.location).toEqual({ ...PORTO, withinMetres: 0 });
    expect((await queries.findView('unit-3'))?.location).toBeNull();

    const twice = context();
    expect((await locate.execute(located(['unit-1', 'unit-2', 'unit-3', 'gone']), twice.ctx)).isSuccess()).toBe(true);
    expect(twice.published).toEqual([]);

    const moved = context();
    await locate.execute(located(['unit-1'], { latitude: 41.15, longitude: -8.62 }), moved.ctx);
    expect(names(moved.published)).toEqual(['ListingLocatedEvent']);
    expect((await queries.findView('unit-1'))?.location).toEqual({
      latitude: 41.15,
      longitude: -8.62,
      withinMetres: 0,
    });
  });

  it('places the units UnitsAdded drafts when it carries the point, and none when it carries none, once', async () => {
    const first = context();
    await handler().execute(added({ unitIds: ['unit-1'], location: PORTO }), first.ctx);
    expect(names(first.published)).toContain('ListingLocatedEvent');
    expect((await queries.findView('unit-1'))?.location).toEqual({ ...PORTO, withinMetres: 0 });

    const twice = context();
    expect((await handler().execute(added({ unitIds: ['unit-1'], location: PORTO }), twice.ctx)).isSuccess()).toBe(
      true,
    );
    expect(twice.published).toEqual([]);

    const unplaced = context();
    await handler().execute(added({ unitIds: ['unit-2'], location: null }), unplaced.ctx);
    expect(names(unplaced.published)).not.toContain('ListingLocatedEvent');
    expect((await queries.findView('unit-2'))?.location).toBeNull();
  });

  it('places a listing UnitAttached carries the point for, unlisting it, once; an archived one is unlisted and not placed', async () => {
    await handler().execute(added({ unitIds: ['flat-1', 'flat-2'] }), context().ctx);
    for (const id of ['flat-1', 'flat-2']) {
      const unit = (await listings.findById(id)) as Listing;
      unit.relist();
      if (id === 'flat-2') unit.archive({ id: new Id('owner-1'), managesOrganisation: false });
      await listings.save(unit);
    }
    const attach = new UnitAttachedIntegrationEventHandler(listings, NO_ZONE);
    const attached = (listingId: string) =>
      UnitAttachedIntegrationEvent.set({ roomTypeId: 'type-1', listingId, location: PORTO, at: NOW.toISOString() });

    const first = context();
    await attach.execute(attached('flat-1'), first.ctx);
    expect(names(first.published).sort()).toEqual(['ListingLocatedEvent', 'ListingUnlistedEvent']);
    expect((await queries.findView('flat-1'))?.location).toEqual({ ...PORTO, withinMetres: 0 });
    const twice = context();
    await attach.execute(attached('flat-1'), twice.ctx);
    expect(twice.published).toEqual([]);

    const archived = context();
    expect((await attach.execute(attached('flat-2'), archived.ctx)).isSuccess()).toBe(true);
    expect(names(archived.published)).toEqual(['ListingUnlistedEvent']);
    expect((await queries.findView('flat-2'))?.location).toBeNull();
    expect((await attach.execute(attached('gone'), context().ctx)).isSuccess()).toBe(true);
  });
});
