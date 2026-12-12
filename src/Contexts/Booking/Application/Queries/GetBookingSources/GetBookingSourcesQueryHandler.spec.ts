import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { BookingSourcesYear } from '@Contexts/Booking/Domain/Booking/BookingSourcesYear';

import { GetBookingSourcesQueryHandler } from './GetBookingSourcesQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;

function handler() {
  const asked: { hostId: string; year: number }[] = [];
  const instance = new GetBookingSourcesQueryHandler(
    {
      findSourcesByMonth: async (hostId: string, year: BookingSourcesYear) => {
        asked.push({ hostId, year: year.year });
        return [{ month: '2027-03', source: 'widget' as const, bookings: 1, nights: 3 }];
      },
    } as never,
    { isHost: async (id: string) => id === 'host-1' } as never,
  );
  return { instance, asked };
}

describe('GetBookingSourcesQueryHandler (the direct-channel storm)', () => {
  it('reads the caller’s own figures for the year, and nobody else’s', async () => {
    const { instance, asked } = handler();
    const read = await instance.execute({ year: '2027' }, context('host-1'));

    expect(read.isSuccess() && read.data).toEqual([{ month: '2027-03', source: 'widget', bookings: 1, nights: 3 }]);
    expect(asked).toEqual([{ hostId: 'host-1', year: 2027 }]);
  });

  it('refuses a year that is not one, an account that is not a host, and a caller nobody signed in', async () => {
    const { instance, asked } = handler();
    const badYear = await instance.execute({ year: '27' }, context('host-1'));
    expect(badYear.isFailure() && badYear.error.type).toBe('InvalidBookingSourcesYear');
    const traveller = await instance.execute({ year: '2027' }, context('traveller-1'));
    expect(traveller.isFailure() && traveller.error.type).toBe('NotAHost');
    expect((await instance.execute({ year: '2027' }, context())).isFailure()).toBe(true);
    expect(asked).toEqual([]);
  });
});
