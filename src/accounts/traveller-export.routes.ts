import type { FastifyInstance } from 'fastify';
import type { AccountStore } from './account-store';
import { accountOf } from './authentication';
import type { BookingStore } from '../bookings/booking-store';
import { seenBy } from '../bookings/bookings.routes';
import type { FavouriteStore } from '../favourites/favourite-store';
import type { HoldStore } from '../holds/hold-store';
import type { PaymentStore } from '../payments/payment-store';
import type { ReceiptStore } from '../payments/receipt-store';
import type { QuoteStore } from '../quotes/quote-store';

/**
 * The `by` of a change or of conditions, as the traveller who exports may see it: their own account, or none. Another
 * account's id is about someone else, so it is not given; the host's contact is given only where a booking shows it.
 */
function ownBy(by: string | null, accountId: string): string | null {
  return by === accountId ? by : null;
}

/**
 * Registers the export route on `api`, which is already under the API prefix. `GET /accounts/me/export` gives everything
 * OpenStay holds about the signed-in account, for itself: the account without its password, its bookings with their
 * history and conditions, its quotes, its running holds, its favourites and its receipts. Nothing of anyone else is given.
 */
export function registerTravellerExportRoutes(
  api: FastifyInstance,
  accounts: AccountStore,
  bookings: BookingStore,
  payments: PaymentStore,
  quotes: QuoteStore,
  holds: HoldStore,
  favourites: FavouriteStore,
  receipts: ReceiptStore,
): void {
  api.get('/accounts/me/export', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }

    const bookingExports = [];
    for (const booking of await bookings.listByTraveller(account.id)) {
      bookingExports.push({
        ...(await seenBy(booking, account, accounts, payments, bookings)),
        history: (await bookings.history(booking.id)).map(entry => ({
          ...entry,
          by: ownBy(entry.by, account.id),
        })),
        conditions: (await bookings.conditions(booking.id)).map(conditions => ({
          ...conditions,
          by: ownBy(conditions.by, account.id),
        })),
      });
    }

    return reply.code(200).send({
      account: { id: account.id, email: account.email, roles: account.roles },
      bookings: bookingExports,
      quotes: await quotes.listByRequester(account.id),
      holds: await holds.listOf(account.id),
      favourites: await favourites.listOf(account.id),
      receipts: await receipts.forTraveller(account.id),
    });
  });
}
