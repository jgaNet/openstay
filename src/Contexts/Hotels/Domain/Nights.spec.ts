import { Nights, NightState, freeUnits, occupancyOf } from './Nights';
import { roomTypeSearchOf } from './RoomTypeSearch';

const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('Nights, free units and occupancy (the hotels storm)', () => {
  it('lists the nights from a day up to the one before another, and refuses a range that makes no sense', () => {
    expect(Nights.create({ from: '2027-02-27', to: '2027-03-02' }).data?.list()).toEqual([
      '2027-02-27',
      '2027-02-28',
      '2027-03-01',
    ]);
    expect(typeOf(Nights.create({ from: '2027-03-02', to: '2027-03-02' }).error)).toBe('InvalidNights');
    expect(typeOf(Nights.create({ from: '2027-02-30', to: '2027-03-02' }).error)).toBe('InvalidNights');
    expect(typeOf(Nights.create({ from: 20270301, to: '2027-03-02' }).error)).toBe('InvalidNights');
    expect(typeOf(Nights.create({ from: '2027-01-01', to: '2028-01-03' }).error)).toBe('InvalidNights');
    expect(Nights.create({ from: '2027-01-01', to: '2028-01-02' }).isSuccess()).toBe(true);
  });

  it('chooses the units free on every night, in their order, among the bookable ones when they are named', () => {
    const states = new Map<string, NightState[]>([
      ['a', ['free', 'blocked']],
      ['b', ['free', 'free']],
    ]);
    expect(freeUnits(['a', 'b', 'c'], states)).toEqual(['b', 'c']);
    expect(freeUnits(['a', 'b', 'c'], states, new Set(['b']))).toEqual(['b']);
  });

  it('counts each night over the units', () => {
    const states = new Map<string, NightState[]>([
      ['a', ['free', 'blocked']],
      ['b', ['booked', 'free']],
    ]);
    expect(occupancyOf(['a', 'b'], ['d1', 'd2'], states)).toEqual([
      { date: 'd1', units: 2, free: 1, booked: 1, blocked: 0 },
      { date: 'd2', units: 2, free: 1, booked: 0, blocked: 1 },
    ]);
  });

  it('reads a search of room types: a city, the nights, and the guests one unit takes, 1 when not said', () => {
    const search = roomTypeSearchOf({ city: ' Porto ', from: '2027-03-01', to: '2027-03-02' }).data;
    expect(search).toMatchObject({ city: 'Porto', guests: 1 });
    expect(typeOf(roomTypeSearchOf({ from: '2027-03-01', to: '2027-03-02' }).error)).toBe('InvalidRoomTypeSearch');
    expect(typeOf(roomTypeSearchOf({ city: 'Porto', from: '2027-03-01', to: '2027-03-02', guests: 0 }).error)).toBe(
      'InvalidRoomTypeSearch',
    );
    expect(typeOf(roomTypeSearchOf({ city: 'Porto', from: '2027-03-01', to: '2027-03-02', guests: NaN }).error)).toBe(
      'InvalidRoomTypeSearch',
    );
    expect(typeOf(roomTypeSearchOf({ city: 'Porto' }).error)).toBe('InvalidNights');
  });
});
