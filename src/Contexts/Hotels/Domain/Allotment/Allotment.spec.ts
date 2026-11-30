import { Id } from '@Architecture/Domain';

import { Nights } from '@Contexts/Hotels/Domain/Nights';

import { Allotment } from './Allotment';
import { RoomsAllottedEvent } from './AllotmentEvents';

const AT = new Date('2026-11-30T10:00:00.000Z');
const NIGHTS = Nights.create({ from: '2027-03-01', to: '2027-03-04' }).data as Nights;
const TYPE = { id: 'type-1', establishmentId: 'est-1', capacity: 2 };
const typeOf = (error: unknown) => (error as { type?: string }).type;
const allot = (raw: { rooms?: unknown; guests?: unknown; free?: string[]; nights?: Nights; today?: string } = {}) =>
  Allotment.allot({
    roomType: TYPE,
    by: new Id('traveller-1'),
    rooms: raw.rooms ?? 2,
    guests: raw.guests ?? 3,
    nights: raw.nights ?? NIGHTS,
    free: raw.free ?? ['u1', 'u2', 'u3'],
    today: raw.today ?? '2026-11-30',
    at: AT,
  });

describe('Allotment (the hotels storm)', () => {
  it('names the first free units, one per room, for the party, and records it', () => {
    const allotment = allot().data as Allotment;
    expect(allotment.unitIds).toEqual(['u1', 'u2']);
    expect(allotment.toSnapshot()).toMatchObject({
      accountId: 'traveller-1',
      guests: 3,
      from: '2027-03-01',
      to: '2027-03-04',
      version: 0,
    });
    expect(allotment.pullDomainEvents()).toEqual([
      RoomsAllottedEvent.set({
        allotmentId: allotment._id.value,
        roomTypeId: 'type-1',
        accountId: 'traveller-1',
        unitIds: ['u1', 'u2'],
        from: '2027-03-01',
        to: '2027-03-04',
        guests: 3,
        at: AT.toISOString(),
      }),
    ]);
  });

  it('refuses by name what makes no sense, and fewer free units than rooms', () => {
    expect(typeOf(allot({ rooms: 0 }).error)).toBe('InvalidRoomCount');
    expect(typeOf(allot({ rooms: 11, guests: 11 }).error)).toBe('InvalidRoomCount');
    expect(typeOf(allot({ rooms: 1.5 }).error)).toBe('InvalidRoomCount');
    expect(typeOf(allot({ guests: 1 }).error)).toBe('InvalidGuests');
    expect(typeOf(allot({ guests: 5 }).error)).toBe('TooManyGuests');
    expect(typeOf(allot({ today: '2027-03-02' }).error)).toBe('StayInThePast');
    expect(typeOf(allot({ free: ['u3'] }).error)).toBe('NotEnoughFreeUnits');
    expect(allot({ today: '2027-03-01' }).isSuccess()).toBe(true);
  });

  it('is rebuilt from its snapshot, records nothing, and throws on a corrupted one', () => {
    const allotment = allot().data as Allotment;
    const again = Allotment.fromSnapshot({ ...allotment.toSnapshot(), version: 1 });
    expect(again.toSnapshot()).toEqual({ ...allotment.toSnapshot(), version: 1 });
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() => Allotment.fromSnapshot({ ...allotment.toSnapshot(), unitIds: [] })).toThrow();
  });
});
