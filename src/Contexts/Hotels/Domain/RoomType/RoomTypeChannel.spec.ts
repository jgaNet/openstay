import { Id } from '@Architecture/Domain';

import { EstablishmentActor } from '@Contexts/Hotels/Domain/Actor';
import { NightState } from '@Contexts/Hotels/Domain/Nights';

import { EstablishmentTerms, RoomType } from './RoomType';

const AT = new Date('2027-03-01T10:00:00.000Z');
const ESTABLISHMENT: EstablishmentTerms = {
  id: 'est-1',
  organisationId: 'org-1',
  hostId: 'owner-1',
  city: 'Porto',
  country: 'PT',
  currency: 'EUR',
};
const owner: EstablishmentActor = { id: new Id('acc-1'), permission: 'owner' };

function withUnits(count: number): { roomType: RoomType; units: string[] } {
  const roomType = RoomType.addType({
    establishment: ESTABLISHMENT,
    by: owner,
    details: { name: 'Double room', description: 'River view', capacity: 2 },
    nightlyPrice: 9000,
    at: AT,
  }).data as RoomType;
  const units = roomType.addUnits(owner, count, null, AT).data as string[];
  roomType.pullDomainEvents();
  return { roomType, units };
}

const states = (byUnit: Record<string, NightState[]>) => new Map(Object.entries(byUnit));
const facts = (roomType: RoomType) =>
  roomType.pullDomainEvents().map(each => [each.name, (each.payload as { units?: unknown }).units]);

describe('RoomType and the channel manager (the hotel-distribution storm)', () => {
  it('closes u − n units on a night, the last units first, and records which', () => {
    const { roomType, units } = withUnits(3);
    roomType.followChannelAvailability([{ date: '2027-03-02', rooms: 1 }], states({}), AT);
    expect(facts(roomType)).toEqual([
      [
        'UnitsClosedByChannelEvent',
        [
          { unitId: units[1], nights: ['2027-03-02'] },
          { unitId: units[2], nights: ['2027-03-02'] },
        ],
      ],
    ]);
    expect(roomType.channelClosed).toEqual({ [units[1]]: ['2027-03-02'], [units[2]]: ['2027-03-02'] });
  });

  it('counts a unit booked or blocked on Port Ouvert as closed, and keeps the units it closed first', () => {
    const { roomType, units } = withUnits(3);
    roomType.followChannelAvailability([{ date: '2027-03-02', rooms: 2 }], states({}), AT);
    roomType.pullDomainEvents();
    // units[2] is closed by the channel manager; units[0] is now booked: one room is free, so units[1] is closed beside units[2].
    roomType.followChannelAvailability([{ date: '2027-03-02', rooms: 0 }], states({ [units[0]]: ['booked'] }), AT);
    expect(facts(roomType)).toEqual([['UnitsClosedByChannelEvent', [{ unitId: units[1], nights: ['2027-03-02'] }]]]);

    const blocked = withUnits(2);
    blocked.roomType.followChannelAvailability(
      [{ date: '2027-03-02', rooms: 1 }],
      states({ [blocked.units[1]]: ['blocked'] }),
      AT,
    );
    expect(blocked.roomType.pullDomainEvents()).toEqual([]);
  });

  it('opens only the nights it closed, as the rooms free grow, and nothing twice', () => {
    const { roomType, units } = withUnits(2);
    roomType.followChannelAvailability(
      [
        { date: '2027-03-02', rooms: 0 },
        { date: '2027-03-03', rooms: 0 },
      ],
      states({}),
      AT,
    );
    roomType.pullDomainEvents();
    roomType.followChannelAvailability([{ date: '2027-03-02', rooms: 1 }], states({}), AT);
    // The last units stay closed: the first one is opened.
    expect(facts(roomType)).toEqual([['UnitsOpenedByChannelEvent', [{ unitId: units[0], nights: ['2027-03-02'] }]]]);
    roomType.followChannelAvailability([{ date: '2027-03-02', rooms: 1 }], states({}), AT);
    expect(roomType.pullDomainEvents()).toEqual([]);
  });

  it('opens every night it closed when the establishment is disconnected, and forgets the nights past', () => {
    const { roomType, units } = withUnits(1);
    roomType.followChannelAvailability(
      [
        { date: '2027-02-28', rooms: 0 },
        { date: '2027-03-05', rooms: 0 },
      ],
      states({}),
      AT,
    );
    expect(facts(roomType)).toEqual([['UnitsClosedByChannelEvent', [{ unitId: units[0], nights: ['2027-03-05'] }]]]);
    roomType.openChannelNights(AT);
    expect(facts(roomType)).toEqual([['UnitsOpenedByChannelEvent', [{ unitId: units[0], nights: ['2027-03-05'] }]]]);
    expect(roomType.channelClosed).toEqual({});
    expect(RoomType.fromSnapshot(roomType.toSnapshot()).channelClosed).toEqual({});
  });

  it('passes on the rates in the establishment’s currency, and the restrictions from today', () => {
    const { roomType } = withUnits(1);
    expect(roomType.setChannelRates([{ date: '2027-03-02', price: 9500 }], 'USD', AT)).toBe(false);
    expect(roomType.setChannelRates([{ date: '2027-03-02', price: 9500 }], 'EUR', AT)).toBe(true);
    expect(
      roomType.setChannelRestrictions(
        [
          { date: '2027-02-27', minNightsFromArrival: 2, closedToArrival: null, closedToDeparture: null },
          { date: '2027-03-02', minNightsFromArrival: 2, closedToArrival: null, closedToDeparture: null },
        ],
        AT,
      ),
    ).toBe(true);
    const events = roomType.pullDomainEvents();
    expect(events.map(each => each.name)).toEqual(['RoomTypeRatesSetEvent', 'RoomTypeRestrictionsSetEvent']);
    expect((events[1].payload as { nights: unknown[] }).nights).toHaveLength(1);
  });
});
