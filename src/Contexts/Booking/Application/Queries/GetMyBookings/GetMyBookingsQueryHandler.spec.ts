import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { GetMyBookingsQueryHandler } from './GetMyBookingsQueryHandler';

const context = (id: string) => ({ auth: { subjectId: id, role: Role.USER } }) as unknown as ExecutionContext;
const stay = (id: string, checkIn: string, checkOut: string) => ({ id, checkIn, checkOut, status: 'confirmed' });

function handler(now: string) {
  return new GetMyBookingsQueryHandler(
    {
      findByTraveller: async () => [
        stay('before', '2027-03-02', '2027-03-05'),
        stay('arriving', '2027-03-01', '2027-03-03'),
        stay('leaving-tomorrow', '2027-02-27', '2027-03-02'),
        stay('left-today', '2027-02-26', '2027-03-01'),
        stay('long-gone', '2026-12-01', '2026-12-03'),
      ],
    } as never,
    () => new Date(now),
  );
}

describe('GetMyBookingsQueryHandler: where each stay stands, on Akoste’s date', () => {
  it('upcoming before its check-in, ongoing from it to the day before its check-out, past from its check-out on', async () => {
    const read = await handler('2027-03-01T10:00:00Z').execute(undefined, context('traveller-1'));
    if (!read.isSuccess()) throw new Error('refused');
    expect(read.data.map(booking => [booking.id, booking.stay])).toEqual([
      ['before', 'upcoming'],
      ['arriving', 'ongoing'],
      ['leaving-tomorrow', 'ongoing'],
      ['left-today', 'past'],
      ['long-gone', 'past'],
    ]);
  });

  it('reads the day from the clock it is given, not the machine’s: the same stays a day earlier', async () => {
    const read = await handler('2027-02-28T23:59:00Z').execute(undefined, context('traveller-1'));
    if (!read.isSuccess()) throw new Error('refused');
    expect(read.data.map(booking => booking.stay)).toEqual(['upcoming', 'upcoming', 'ongoing', 'ongoing', 'past']);
  });

  it('refuses a caller who is not signed in', async () => {
    const read = await handler('2027-03-01T10:00:00Z').execute(undefined, { auth: {} } as unknown as ExecutionContext);
    expect(read.isFailure()).toBe(true);
  });
});
