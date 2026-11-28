import { ArrivalDays } from './ArrivalDays';
import { InvalidArrivalDays, UnknownWeekday } from './ListingExceptions';

describe('ArrivalDays', () => {
  it('is every day for a start and for an end until the host sets them', () => {
    const every = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    expect(ArrivalDays.unset().checkInDays).toEqual(every);
    expect(ArrivalDays.unset().checkOutDays).toEqual(every);
  });

  it('keeps each list once and in the order of the week, whatever order the host gave it', () => {
    const days = ArrivalDays.create({ checkInDays: ['sunday', 'saturday', 'saturday'], checkOutDays: ['friday'] });
    expect(days.isFailure()).toBe(false);
    expect(days.data?.checkInDays).toEqual(['saturday', 'sunday']);
    expect(days.data?.checkOutDays).toEqual(['friday']);
  });

  it('refuses an empty list, a list that is not a list, and a day that is not one of the seven', () => {
    expect(ArrivalDays.create({ checkInDays: [], checkOutDays: ['monday'] }).error).toBeInstanceOf(InvalidArrivalDays);
    expect(ArrivalDays.create({ checkInDays: ['monday'], checkOutDays: 'monday' }).error).toBeInstanceOf(
      InvalidArrivalDays,
    );
    expect(ArrivalDays.create({ checkInDays: ['funday'], checkOutDays: ['monday'] }).error).toBeInstanceOf(
      UnknownWeekday,
    );
    expect(ArrivalDays.create({ checkInDays: ['monday'], checkOutDays: ['Saturday'] }).error).toBeInstanceOf(
      UnknownWeekday,
    );
  });
});
