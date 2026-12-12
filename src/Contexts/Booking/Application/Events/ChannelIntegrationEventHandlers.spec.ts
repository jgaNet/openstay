import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import {
  RoomTypeRestrictionsSetIntegrationEvent,
  UnitsClosedByChannelIntegrationEvent,
  UnitsOpenedByChannelIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { RoomTypeRestrictionsSetIntegrationEventHandler } from './RoomTypeRestrictionsSetIntegrationEventHandler';
import { UnitsClosedByChannelIntegrationEventHandler } from './UnitsClosedByChannelIntegrationEventHandler';
import { UnitsOpenedByChannelIntegrationEventHandler } from './UnitsOpenedByChannelIntegrationEventHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');

class Calendars implements Partial<IListingCalendarRepository> {
  readonly kept = new Map<string, ListingCalendar>();
  async findByListing(listingId: string): Promise<ListingCalendar | null> {
    const kept = this.kept.get(listingId);
    return kept ? ListingCalendar.fromSnapshot(kept.toSnapshot()) : null;
  }
  async save(calendar: ListingCalendar): Promise<IResult<undefined>> {
    this.kept.set(calendar.listingId, ListingCalendar.fromSnapshot(calendar.toSnapshot()));
    return Result.ok(undefined);
  }
}

function context() {
  const published: { name: string; payload: unknown }[] = [];
  const ctx = {
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string; payload: unknown }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}

const listings = {
  findById: async (id: string) => (id === 'gone' ? null : ({ id, hostId: 'owner-1' } as ListingTerms)),
} as unknown as IListingTerms;

const units = (nights: string[]) => ({
  roomTypeId: 'type-1',
  units: [
    { unitId: 'unit-1', nights },
    { unitId: 'gone', nights },
  ],
  at: NOW.toISOString(),
});

describe('The channel manager’s nights in the units’ calendars (Hotels → Booking, the hotel-distribution storm)', () => {
  it('closes the nights apart from the host’s blocks, opens only those, and does each once', async () => {
    const calendars = new Calendars();
    const closing = new UnitsClosedByChannelIntegrationEventHandler(
      listings,
      calendars as unknown as IListingCalendarRepository,
      () => NOW,
    );
    const opening = new UnitsOpenedByChannelIntegrationEventHandler(
      calendars as unknown as IListingCalendarRepository,
      () => NOW,
    );

    const first = context();
    await closing.execute(UnitsClosedByChannelIntegrationEvent.set(units(['2027-03-02', '2027-03-03'])), first.ctx);
    expect(first.published.map(each => [each.name, each.payload])).toEqual([
      ['NightsClosedByChannelEvent', { listingId: 'unit-1', nights: ['2027-03-02', '2027-03-03'] }],
    ]);
    const unit = (await calendars.findByListing('unit-1')) as ListingCalendar;
    expect(unit.givesEveryNight(['2027-03-02'], NOW)).toBe(false);

    const twice = context();
    await closing.execute(UnitsClosedByChannelIntegrationEvent.set(units(['2027-03-02', '2027-03-03'])), twice.ctx);
    expect(twice.published).toEqual([]);

    const opened = context();
    await opening.execute(UnitsOpenedByChannelIntegrationEvent.set(units(['2027-03-02'])), opened.ctx);
    expect(opened.published.map(each => each.payload)).toEqual([{ listingId: 'unit-1', nights: ['2027-03-02'] }]);
    const after = (await calendars.findByListing('unit-1')) as ListingCalendar;
    expect(after.givesEveryNight(['2027-03-02'], NOW)).toBe(true);
    expect(after.givesEveryNight(['2027-03-03'], NOW)).toBe(false);
  });

  it('sets the restrictions on each unit as its host would, keeping what the channel manager did not say', async () => {
    const calendars = new Calendars();
    const before = ListingCalendar.create({ listingId: 'unit-1', hostId: new Id('owner-1') });
    before.restrict(
      { id: new Id('owner-1'), managesOrganisation: false },
      [{ date: '2027-03-02', closedToDeparture: true }],
      NOW,
    );
    await calendars.save(before);
    const handler = new RoomTypeRestrictionsSetIntegrationEventHandler(
      listings,
      calendars as unknown as IListingCalendarRepository,
      () => NOW,
    );
    const restricted = RoomTypeRestrictionsSetIntegrationEvent.set({
      roomTypeId: 'type-1',
      unitIds: ['unit-1', 'unit-2', 'gone'],
      nights: [{ date: '2027-03-02', minNightsFromArrival: 2, closedToArrival: null, closedToDeparture: null }],
      at: NOW.toISOString(),
    });

    const first = context();
    expect((await handler.execute(restricted, first.ctx)).isSuccess()).toBe(true);
    expect(first.published.map(each => (each.payload as { listingId: string }).listingId)).toEqual([
      'unit-1',
      'unit-2',
    ]);
    expect(((await calendars.findByListing('unit-1')) as ListingCalendar).restrictionOf('2027-03-02')).toEqual({
      minNightsFromArrival: 2,
      closedToArrival: false,
      closedToDeparture: true,
    });

    const twice = context();
    await handler.execute(restricted, twice.ctx);
    expect(twice.published).toEqual([]);
  });
});
