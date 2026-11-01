import { Listing, ListingSnapshot } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription, ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

const fields: ListingFields = {
  title: 'Canal-side loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

const HOST = 'host-1';
const STRANGER = 'stranger-1';
const DRAFTED_AT = '2026-01-01T10:00:00.000Z';
const FIRST_PUBLISHED_AT = '2026-01-02T10:00:00.000Z';
const LATER = '2026-01-03T10:00:00.000Z';

function draft(): Listing {
  const description = ListingDescription.create(fields);
  if (description.isFailure()) throw new Error('the fixture is valid');
  const listing = Listing.create({ hostId: HOST, description: description.data, at: DRAFTED_AT });
  if (listing.isFailure()) throw new Error('a draft is always made');
  return listing.data;
}

function newDescription(changes: Partial<ListingFields>): ListingDescription {
  const description = ListingDescription.create({ ...fields, ...changes });
  if (description.isFailure()) throw new Error('the fixture is valid');
  return description.data;
}

function eventNames(listing: Listing): string[] {
  return listing.pullDomainEvents().map(event => event.name);
}

describe('Listing', () => {
  it('is a draft of its host, with an identity it generated, and records that it was drafted', () => {
    const listing = draft();

    expect(listing.status).toBe(ListingStatus.DRAFT);
    expect(listing.hostId).toBe(HOST);
    expect(listing._id.value).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(listing.version).toBe(0);
    expect(eventNames(listing)).toEqual(['ListingDraftedEvent']);
  });

  it('is published by its host, and keeps the moment it was first published when it is published again', () => {
    const listing = draft();
    listing.pullDomainEvents();

    expect(listing.publish({ actorId: HOST, at: FIRST_PUBLISHED_AT }).isSuccess()).toBe(true);
    expect(listing.status).toBe(ListingStatus.PUBLISHED);
    expect(listing.firstPublishedAt).toBe(FIRST_PUBLISHED_AT);

    expect(listing.suspend({ actorId: HOST }).isSuccess()).toBe(true);
    expect(listing.publish({ actorId: HOST, at: LATER }).isSuccess()).toBe(true);
    expect(listing.status).toBe(ListingStatus.PUBLISHED);
    expect(listing.firstPublishedAt).toBe(FIRST_PUBLISHED_AT);
    expect(eventNames(listing)).toEqual(['ListingPublishedEvent', 'ListingSuspendedEvent', 'ListingPublishedEvent']);
  });

  it('refuses a change by anyone but its host, whatever the change', () => {
    const listing = draft();
    listing.publish({ actorId: HOST });

    const publish = listing.publish({ actorId: STRANGER });
    const describe = listing.describe({ actorId: STRANGER, description: newDescription({ title: 'Mine now' }) });
    const suspend = listing.suspend({ actorId: STRANGER });
    const archive = listing.archive({ actorId: STRANGER });

    expect([publish, describe, suspend, archive].map(result => result.isFailure() && result.error.type)).toEqual([
      'NotTheHost',
      'NotTheHost',
      'NotTheHost',
      'NotTheHost',
    ]);
    expect(listing.status).toBe(ListingStatus.PUBLISHED);
    expect(listing.description.details.title).toBe('Canal-side loft');
  });

  it('refuses to publish a published or an archived listing, and to suspend one that is not published', () => {
    const drafted = draft();
    expect(drafted.suspend({ actorId: HOST }).isFailure()).toBe(true);
    expect(drafted.status).toBe(ListingStatus.DRAFT);

    const published = draft();
    published.publish({ actorId: HOST });
    const again = published.publish({ actorId: HOST });
    expect(again.isFailure() && again.error.type).toBe('ListingAlreadyPublished');

    const archived = draft();
    archived.archive({ actorId: HOST });
    const publishArchived = archived.publish({ actorId: HOST });
    expect(publishArchived.isFailure() && publishArchived.error.type).toBe('ListingArchived');
  });

  it('is archived from any state, and then changes no more', () => {
    const listing = draft();
    listing.publish({ actorId: HOST });
    listing.suspend({ actorId: HOST });

    expect(listing.archive({ actorId: HOST }).isSuccess()).toBe(true);
    expect(listing.status).toBe(ListingStatus.ARCHIVED);

    const refusals = [
      listing.publish({ actorId: HOST }),
      listing.suspend({ actorId: HOST }),
      listing.archive({ actorId: HOST }),
      listing.describe({ actorId: HOST, description: newDescription({ title: 'Too late' }) }),
    ];
    expect(refusals.map(result => result.isFailure() && result.error.type)).toEqual([
      'ListingArchived',
      'ListingArchived',
      'ListingArchived',
      'ListingArchived',
    ]);
    expect(listing.description.details.title).toBe('Canal-side loft');
  });

  it('replaces every field of its description at any time until it is archived', () => {
    const listing = draft();
    listing.publish({ actorId: HOST });

    const described = listing.describe({ actorId: HOST, description: newDescription({ nightlyPrice: 15000 }) });

    expect(described.isSuccess()).toBe(true);
    expect(listing.description.details.nightlyPrice).toBe(15000);
    expect(eventNames(listing)).toEqual(['ListingDraftedEvent', 'ListingPublishedEvent', 'ListingDescribedEvent']);
  });

  it('is rebuilt from its snapshot as it was, records nothing, and throws on corrupted storage', () => {
    const listing = draft();
    listing.publish({ actorId: HOST, at: FIRST_PUBLISHED_AT });
    listing.pullDomainEvents();
    const snapshot: ListingSnapshot = listing.toSnapshot();

    const rebuilt = Listing.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.version).toBe(0);
    expect(eventNames(rebuilt)).toEqual([]);
    expect(() => Listing.fromSnapshot({ ...snapshot, status: 'lost' })).toThrow('Corrupted status');
    expect(() => Listing.fromSnapshot({ ...snapshot, description: { ...fields, capacity: 99 } })).toThrow(
      'Corrupted description',
    );
  });

  describe('seasonal prices', () => {
    const span = (from: string, to: string) => NightSpan.create({ from, to }).data as NightSpan;

    it('are set and cleared by the host, each recorded, and survive a rebuild from storage', () => {
      const listing = draft();
      listing.pullDomainEvents();

      expect(
        listing
          .setSeasonalPrice({ actorId: HOST, span: span('2099-08-01', '2099-08-10'), nightlyPrice: 20000 })
          .isSuccess(),
      ).toBe(true);
      expect(listing.clearSeasonalPrices({ actorId: HOST, span: span('2099-08-01', '2099-08-03') }).isSuccess()).toBe(
        true,
      );
      expect(listing.seasonalPrices).toEqual([{ from: '2099-08-03', to: '2099-08-10', nightlyPrice: 20000 }]);
      expect(eventNames(listing)).toEqual(['SeasonalPriceSetEvent', 'SeasonalPricesClearedEvent']);
      expect(Listing.fromSnapshot(listing.toSnapshot()).seasonalPrices).toEqual(listing.seasonalPrices);
    });

    it('are refused to anyone but the host, below 100 cents, and on an archived listing', () => {
      const listing = draft();
      listing.pullDomainEvents();

      const stranger = listing.setSeasonalPrice({
        actorId: STRANGER,
        span: span('2099-08-01', '2099-08-02'),
        nightlyPrice: 20000,
      });
      expect(stranger.error?.type).toBe('NotTheHost');
      const cheap = listing.setSeasonalPrice({
        actorId: HOST,
        span: span('2099-08-01', '2099-08-02'),
        nightlyPrice: 99,
      });
      expect(cheap.error?.type).toBe('InvalidSeasonalPrice');
      expect(
        listing.clearSeasonalPrices({ actorId: STRANGER, span: span('2099-08-01', '2099-08-02') }).error?.type,
      ).toBe('NotTheHost');
      expect(eventNames(listing)).toEqual([]);

      listing.archive({ actorId: HOST });
      const archived = listing.setSeasonalPrice({
        actorId: HOST,
        span: span('2099-08-01', '2099-08-02'),
        nightlyPrice: 20000,
      });
      expect(archived.error?.type).toBe('ListingArchived');
    });
  });
});
