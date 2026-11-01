import { ArrivalDays } from '@Contexts/Listings/Domain/Listing/ArrivalDays';

const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

describe('ArrivalDays', () => {
  it('is every day, for a check-in and for a check-out, until the host sets them', () => {
    expect(ArrivalDays.defaults().details).toEqual({ checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY });
  });

  it('takes a non-empty list of the seven days, and keeps them in the order monday … sunday', () => {
    const days = ArrivalDays.create({ checkInDays: ['sunday', 'saturday'], checkOutDays: ['friday'] });
    expect(days.isSuccess() && days.data.details).toEqual({
      checkInDays: ['saturday', 'sunday'],
      checkOutDays: ['friday'],
    });
  });

  it('keeps a repeated day once', () => {
    const days = ArrivalDays.create({ checkInDays: ['saturday', 'saturday'], checkOutDays: ['sunday'] });
    expect(days.isSuccess() && days.data.details.checkInDays).toEqual(['saturday']);
  });

  it('refuses an empty list, for a check-in or for a check-out', () => {
    const noCheckIn = ArrivalDays.create({ checkInDays: [], checkOutDays: EVERY_DAY });
    expect(noCheckIn.isFailure() && noCheckIn.error.type).toBe('NoArrivalDays');
    const noCheckOut = ArrivalDays.create({ checkInDays: EVERY_DAY, checkOutDays: [] });
    expect(noCheckOut.isFailure() && noCheckOut.error.type).toBe('NoArrivalDays');
  });

  it('refuses a name that is not one of the seven days', () => {
    for (const day of ['Saturday', 'sat', 'weekend', '']) {
      const days = ArrivalDays.create({ checkInDays: [day], checkOutDays: EVERY_DAY });
      expect(days.isFailure() && days.error.type).toBe('UnknownArrivalDay');
    }
  });
});
