import { expect, jest } from '@jest/globals';

import { NotAllowedException, NotFoundException } from '@Architecture/Domain';
import { EventBus, ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { ITravellerBookings } from '@Contexts/Accounts/Application/Ports/ITravellerBookings';
import { ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';
import { ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';
import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';

const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as EventBus;
const as = (role: Role, subjectId = '') =>
  new ExecutionContext({ traceId: 'trace', eventBus, auth: { subjectId, role } });

/** Every port records whom it was asked about, so the spec can prove that only the caller was looked up. */
const asked: string[] = [];
const accounts: IAccountQueries = {
  findView: async id => (id === 'ana' ? { id, email: 'ana@example.test', roles: ['traveller'] } : undefined),
};
const bookings: ITravellerBookings = {
  bookingsOf: async id => (
    asked.push(`bookings:${id}`),
    [
      {
        id: 'b1',
        listingId: 'l1',
        checkIn: '2030-06-01',
        checkOut: '2030-06-04',
        guests: 2,
        total: 30000,
        status: 'confirmed',
        cancellationPolicy: 'moderate',
        history: [{ status: 'confirmed', by: null, at: '2030-01-01T10:00:00.000Z' }],
        conditions: [],
      },
    ]
  ),
  quotesOf: async id => (asked.push(`quotes:${id}`), []),
  holdsOf: async id => (asked.push(`holds:${id}`), []),
};
const favourites: ITravellerFavourites = {
  listFor: async id => (
    asked.push(`favourites:${id}`),
    [{ id: 'l1', title: 'A place', city: 'Lisbon', nightlyPrice: 10000, status: 'published' }]
  ),
};
const receipts: ITravellerReceipts = {
  ofTraveller: async id => (
    asked.push(`receipts:${id}`),
    [{ number: 1, kind: 'payment', bookingId: 'b1', amount: 30000, at: '2030-01-01T10:00:00.000Z' }]
  ),
};

const handler = new ExportMyDataQueryHandler(accounts, bookings, favourites, receipts);

beforeEach(() => {
  asked.length = 0;
});

describe('ExportMyData', () => {
  it('refuses an anonymous caller and asks no port anything', async () => {
    const result = await handler.execute(undefined, as(Role.GUEST));

    expect(result.error).toBeInstanceOf(NotAllowedException);
    expect(asked).toEqual([]);
  });

  it('gives a signed-in account its own account, bookings, quotes, holds, favourites and receipts', async () => {
    const result = await handler.execute(undefined, as(Role.USER, 'ana'));

    expect(result.data).toEqual({
      account: { id: 'ana', email: 'ana@example.test', roles: ['traveller'] },
      bookings: [expect.objectContaining({ id: 'b1', status: 'confirmed' })],
      quotes: [],
      holds: [],
      favourites: [expect.objectContaining({ id: 'l1' })],
      receipts: [expect.objectContaining({ number: 1, kind: 'payment' })],
    });
  });

  it('asks every port about the caller and about nobody else', async () => {
    await handler.execute(undefined, as(Role.USER, 'ana'));

    expect(asked).toEqual(['bookings:ana', 'quotes:ana', 'holds:ana', 'favourites:ana', 'receipts:ana']);
  });

  it('says the account does not exist when the caller has none', async () => {
    const result = await handler.execute(undefined, as(Role.USER, 'ghost'));

    expect(result.error).toBeInstanceOf(NotFoundException);
    expect(asked).toEqual([]);
  });
});
