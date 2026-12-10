import { Role } from '@SharedKernel/Domain';
import { ExecutionContext } from '@Architecture/Application';

import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';

const account = { id: 'a-1', email: 'a@example.com', roles: ['traveller' as const] };
const asked: string[] = [];

function handler(known = true) {
  const note = (name: string) => (id: string) => {
    asked.push(`${name}:${id}`);
    return Promise.resolve([]);
  };
  return new ExportMyDataQueryHandler(
    { findView: async () => (known ? account : null) } as never,
    { bookingsOf: note('bookings'), quotesOf: note('quotes'), holdsOf: note('holds') },
    { favouritesOf: note('favourites') },
    { receiptsOf: note('receipts') },
    () => new Date('2026-11-12T10:00:00.000Z'),
    {
      findByAccount: (id: string) => {
        asked.push(`passport:${id}`);
        return Promise.resolve(null);
      },
      findByPhoto: () => Promise.resolve(null),
      findPhoto: () => Promise.resolve(null),
    },
  );
}

const signedIn = (id: string) => ({ auth: { subjectId: id, role: Role.USER } }) as unknown as ExecutionContext;

describe('ExportMyDataQueryHandler', () => {
  it('asks every port for the caller alone, and answers the account without a password', async () => {
    const result = await handler().handle({}, signedIn('a-1'));

    expect(result.isSuccess()).toBe(true);
    expect(result.data).toEqual({
      account,
      bookings: [],
      quotes: [],
      holds: [],
      favourites: [],
      receipts: [],
      passport: null,
    });
    expect(asked.sort()).toEqual(
      ['bookings:a-1', 'favourites:a-1', 'holds:a-1', 'passport:a-1', 'quotes:a-1', 'receipts:a-1'].sort(),
    );
  });

  it('refuses a caller who is not signed in', async () => {
    const result = await handler().handle({}, { auth: {} } as unknown as ExecutionContext);
    expect(result.isFailure()).toBe(true);
  });

  it('refuses an account that does not exist', async () => {
    const result = await handler(false).handle({}, signedIn('ghost'));
    expect(result.isFailure()).toBe(true);
  });
});
