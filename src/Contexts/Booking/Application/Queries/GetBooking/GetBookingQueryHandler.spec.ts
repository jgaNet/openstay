import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { GetBookingQueryHandler } from './GetBookingQueryHandler';

const context = (id: string) => ({ auth: { subjectId: id, role: Role.USER } }) as unknown as ExecutionContext;

type Status = 'requested' | 'confirmed' | 'cancelled' | 'declined';

function handler(given: { status: Status; payment: string | null; bookingPaid: boolean }) {
  const view = {
    id: 'booking-1',
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    hostId: 'host-1',
    checkIn: '2027-03-02',
    checkOut: '2027-03-05',
    lines: [{ label: 'Nights', for: 'host', amount: 30000 }],
    currency: 'EUR',
    cancellationPolicy: 'flexible',
    status: given.status,
  };
  return new GetBookingQueryHandler(
    {
      findView: async () => view,
      findArrival: async () => ({ paid: given.bookingPaid }),
    } as never,
    { emailOf: async (id: string) => `${id}@example.com` } as never,
    { findById: async () => ({ organisationId: null }) } as never,
    { permissionIn: async () => null } as never,
    {
      of: async () =>
        given.payment === null ? null : { status: given.payment, amount: 30000, fee: 0, refunded: 0, verified: false },
    } as never,
    () => new Date('2027-01-01T00:00:00Z'),
  );
}

async function contactOf(given: { status: Status; payment: string | null; bookingPaid: boolean }, reader: string) {
  const read = await handler(given).execute({ bookingId: 'booking-1' }, context(reader));
  if (!read.isSuccess()) throw new Error('refused');
  return (read.data as { contact?: { email: string } }).contact;
}

describe('GetBookingQueryHandler: who reads the other party’s email', () => {
  it('nobody, while a confirmed booking is due or its payment under way: booking without paying collects no address', async () => {
    for (const payment of [null, 'due', 'pending', 'requires_action']) {
      expect(await contactOf({ status: 'confirmed', payment, bookingPaid: false }, 'traveller-1')).toBeUndefined();
      expect(await contactOf({ status: 'confirmed', payment, bookingPaid: false }, 'host-1')).toBeUndefined();
    }
  });

  it('each party, once the payment is paid or declared, or the stay owes nothing', async () => {
    expect(await contactOf({ status: 'confirmed', payment: 'paid', bookingPaid: false }, 'traveller-1')).toEqual({
      email: 'host-1@example.com',
    });
    expect(await contactOf({ status: 'confirmed', payment: 'declared', bookingPaid: false }, 'host-1')).toEqual({
      email: 'traveller-1@example.com',
    });
    // A free stay: Payments owes nothing for it, Booking reads it settled.
    expect(await contactOf({ status: 'confirmed', payment: null, bookingPaid: true }, 'traveller-1')).toEqual({
      email: 'host-1@example.com',
    });
  });

  it('on a cancelled booking, under the same condition; never on a request or a declined one', async () => {
    expect(await contactOf({ status: 'cancelled', payment: 'due', bookingPaid: false }, 'host-1')).toBeUndefined();
    expect(await contactOf({ status: 'cancelled', payment: 'paid', bookingPaid: true }, 'host-1')).toEqual({
      email: 'traveller-1@example.com',
    });
    expect(await contactOf({ status: 'requested', payment: 'paid', bookingPaid: true }, 'host-1')).toBeUndefined();
    expect(await contactOf({ status: 'declined', payment: 'paid', bookingPaid: true }, 'host-1')).toBeUndefined();
  });
});
