import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { UnitsBlockedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { UnitsBlockedIntegrationEventHandler } from './UnitsBlockedIntegrationEventHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');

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

const blocked = UnitsBlockedIntegrationEvent.set({
  roomTypeId: 'type-1',
  unitIds: ['unit-1', 'unit-2', 'gone'],
  from: '2027-03-01',
  to: '2027-03-03',
  at: NOW.toISOString(),
});

describe('UnitsBlockedIntegrationEventHandler (Hotels → Booking)', () => {
  it('blocks each unit’s calendar as its host would, leaves a unit a booking took since, and does it once however often it is told', async () => {
    const calendars = new Calendars();
    // unit-2 was booked on 2027-03-02 after Hotels chose it: its booking stands.
    const taken = ListingCalendar.create({ listingId: 'unit-2', hostId: new Id('owner-1') });
    taken.take(new Id('booking-1'), ['2027-03-02'], { at: NOW });
    await calendars.save(taken);
    const listings = {
      findById: async (id: string) => (id === 'gone' ? null : ({ id, hostId: 'owner-1' } as ListingTerms)),
    } as unknown as IListingTerms;
    const handler = new UnitsBlockedIntegrationEventHandler(
      listings,
      calendars as unknown as IListingCalendarRepository,
      () => NOW,
    );

    const first = context();
    expect((await handler.execute(blocked, first.ctx)).isSuccess()).toBe(true);
    expect(first.published.map(each => [each.name, each.payload])).toEqual([
      ['NightsBlockedEvent', { listingId: 'unit-1', from: '2027-03-01', to: '2027-03-03' }],
    ]);
    const unit = (await calendars.findByListing('unit-1')) as ListingCalendar;
    expect(unit.givesEveryNight(['2027-03-01'], NOW)).toBe(false);
    expect(unit.givesEveryNight(['2027-03-03'], NOW)).toBe(true);
    expect(((await calendars.findByListing('unit-2')) as ListingCalendar).givesEveryNight(['2027-03-01'], NOW)).toBe(
      true,
    );

    const twice = context();
    expect((await handler.execute(blocked, twice.ctx)).isSuccess()).toBe(true);
    expect(twice.published).toEqual([]);
  });
});
