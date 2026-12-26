import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { GetHostDayQueryHandler } from './GetHostDayQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;

const booking = (id: string, listingId: string, checkIn: string, checkOut: string, status = 'confirmed', expiresAt?: string) => ({ id, listingId, checkIn, checkOut, status, expiresAt }); // prettier-ignore
const elsewhere = (id: string, listingId: string, checkIn: string, checkOut: string, stayed = true) => ({ id, listingId, checkIn, checkOut, stayed, source: 'imported' }); // prettier-ignore

/** A host's bookings and stays elsewhere around 10 July 2027, OpenStay's day in these tests. */
function handler() {
  const asked: { from: string; to: string }[] = [];
  const instance = new GetHostDayQueryHandler(
    {
      findByHostInRange: async (_host: string, from: string, to: string) => {
        asked.push({ from, to });
        return [
          booking('arrives-b', 'L2', '2027-07-10', '2027-07-12'),
          { ...booking('arrives-a', 'L1', '2027-07-10', '2027-07-13'), paidAt: '2027-07-01T10:00:00.000Z' },
          booking('leaves', 'L1', '2027-07-07', '2027-07-10'),
          booking('stays-long', 'L3', '2027-07-01', '2027-07-20'),
          booking('stays-short', 'L4', '2027-07-08', '2027-07-11'),
          booking('cancelled', 'L5', '2027-07-10', '2027-07-12', 'cancelled'),
          booking('waiting', 'L6', '2027-07-10', '2027-07-12', 'requested', '2027-07-10T18:00:00.000Z'),
        ];
      },
      findRequestedByHost: async () => [
        booking('later', 'L6', '2027-09-01', '2027-09-05', 'requested', '2027-07-11T09:00:00.000Z'),
        booking('sooner', 'L6', '2027-07-10', '2027-07-12', 'requested', '2027-07-10T18:00:00.000Z'),
        booking('lapsed', 'L6', '2027-08-01', '2027-08-03', 'expired', '2027-07-09T18:00:00.000Z'),
      ],
    } as never,
    { isHost: async (id: string) => id === 'host-1' } as never,
    {
      ofHostBetween: async () => [
        elsewhere('airbnb-arrives', 'L1', '2027-07-10', '2027-07-11'),
        elsewhere('never-came', 'L2', '2027-07-10', '2027-07-11', false),
      ],
    } as never,
    {
      findByHost: async () => [
        { id: 'L1', title: 'Casa Azul', status: 'published' },
        { id: 'L2', title: 'Loft du port', status: 'published' },
        { id: 'L9', title: 'Gone', status: 'archived' },
      ],
    } as never,
    {
      findByListing: async (id: string) =>
        id === 'L2'
          ? { availability: (nights: string[]) => nights.map(date => ({ date, available: date !== '2027-07-15' })) }
          : null,
    } as never,
    () => new Date('2027-07-10T08:30:00.000Z'),
  );
  return { instance, asked };
}

describe('GetHostDayQueryHandler (the host-today storm)', () => {
  it('tells who arrives, who leaves, who stays and which requests wait, on OpenStay’s day', async () => {
    const { instance, asked } = handler();
    const read = await instance.execute({}, context('host-1'));
    if (!read.isSuccess()) throw new Error('refused');
    const ids = (list: { id: string }[]) => list.map(entry => entry.id);

    expect(read.data.day).toBe('2027-07-10');
    expect(asked).toEqual([
      { from: '2027-07-09', to: '2027-07-11' },
      { from: '2027-07-10', to: '2027-07-24' },
    ]);
    expect(ids(read.data.arrivals)).toEqual(['airbnb-arrives', 'arrives-a', 'arrives-b']);
    expect(read.data.arrivals.map(entry => entry.elsewhere)).toEqual([true, false, false]);
    expect(ids(read.data.departures)).toEqual(['leaves']);
    expect(ids(read.data.staying)).toEqual(['stays-short', 'stays-long']);
    expect(ids(read.data.requests)).toEqual(['sooner', 'later']);
  });

  it('tells what each of the fourteen coming nights is at each listing but the archived ones', async () => {
    const { instance } = handler();
    const read = await instance.execute({}, context('host-1'));
    if (!read.isSuccess()) throw new Error('refused');
    const { nights, listings } = read.data.coming;

    expect(nights).toHaveLength(14);
    expect([nights[0], nights[13]]).toEqual(['2027-07-10', '2027-07-23']);
    expect(listings.map(listing => [listing.listingId, listing.title])).toEqual([
      ['L1', 'Casa Azul'],
      ['L2', 'Loft du port'],
    ]);
    const at = (listingId: string, night: string) =>
      listings.find(listing => listing.listingId === listingId)!.nights[nights.indexOf(night)];
    // A booking confirmed and paid, one confirmed and not paid yet, a night closed, a night free.
    expect(at('L1', '2027-07-10')).toBe('booked');
    expect(at('L1', '2027-07-12')).toBe('booked');
    expect(at('L1', '2027-07-13')).toBe('free');
    expect(at('L2', '2027-07-10')).toBe('waiting');
    expect(at('L2', '2027-07-11')).toBe('waiting');
    expect(at('L2', '2027-07-12')).toBe('free');
    expect(at('L2', '2027-07-15')).toBe('blocked');
  });

  it('refuses an account that is not a host, and a caller nobody signed in', async () => {
    const { instance, asked } = handler();
    const traveller = await instance.execute({}, context('traveller-1'));
    expect(traveller.isFailure() && traveller.error.type).toBe('NotAHost');
    expect((await instance.execute({}, context())).isFailure()).toBe(true);
    expect(asked).toEqual([]);
  });
});
