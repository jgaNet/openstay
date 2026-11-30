import { ExecutionContext } from '@Architecture/Application';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  UnitAttachedIntegrationEvent,
  UnitDetachedIntegrationEvent,
  UnitsAddedIntegrationEvent,
  UnitsAddedPayload,
} from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { CityRegistrationRead } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { TermsStanding } from '@Contexts/Listings/Domain/Listing/AcceptedTerms';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';

import { UnitAttachedIntegrationEventHandler } from './UnitAttachedIntegrationEventHandler';
import { UnitDetachedIntegrationEventHandler } from './UnitDetachedIntegrationEventHandler';
import { UnitsAddedIntegrationEventHandler } from './UnitsAddedIntegrationEventHandler';

/**
 * Listings' anti-corruption handlers on Hotels' facts (ADR 109): a unit added is drafted on the id Hotels announced, moved into the
 * organisation, published as its host would publish it and kept out of the search; one attached is kept out of it, one detached is
 * searched again. Each holds when the same fact is delivered twice.
 */
const NOW = new Date('2026-11-30T10:00:00.000Z');
const NO_RULE: CityRegistrationRead = { required: false, pattern: null };
const ACCEPTED: TermsStanding = { current: 'v1', accepted: 'v1' };
const FILTERS = { currency: null, maxNightlyPrice: null, amenities: [], petsAllowed: false };
let database: PostgresDatabase;
let listings: PostgresListings;
let queries: PostgresListingQueries;
beforeEach(async () => {
  database = await openEphemeralDatabase();
  listings = new PostgresListings(database);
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

const handler = (rule = NO_RULE, terms = ACCEPTED, asked: string[] = []) =>
  new UnitsAddedIntegrationEventHandler(
    listings,
    { registrationOf: async city => (asked.push(city), rule) },
    { of: async accountId => (asked.push(accountId), terms) },
    () => NOW,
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

    const attach = new UnitAttachedIntegrationEventHandler(listings);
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
