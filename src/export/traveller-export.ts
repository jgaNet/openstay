import type { Account, Role } from '../accounts/accounts';
import { Bookings, type Booking } from '../bookings/bookings';
import type { Conditions } from '../bookings/conditions';
import type { HistoryEntry } from '../bookings/history';
import type { Database } from '../database';
import { Favourite, Favourites } from '../favourites/favourites';
import { Hold, Holds } from '../holds/holds';
import type { BookingPayment, BookingPayments } from '../payments/booking-payments';
import { Quote, Quotes } from '../quotes/quotes';
import { ReceiptRead, receiptsOf } from '../receipts/receipts';

/** A booking as its traveller reads it, with its payment, its history, and every version of its conditions. */
export interface ExportedBooking extends Booking {
  payment: BookingPayment | null;
  history: HistoryEntry[];
  conditions: Conditions[];
}

/**
 * Everything OpenStay holds about one traveller: the account (without its password), and the traveller's own bookings,
 * quotes, active holds, favourites and receipts. Nothing about any other account is in it.
 */
export interface TravellerExportBody {
  account: { id: string; email: string; roles: Role[] };
  bookings: ExportedBooking[];
  quotes: Quote[];
  holds: Hold[];
  favourites: Favourite[];
  receipts: ReceiptRead[];
}

/**
 * Gathers a signed-in account's own data for its export. Each booking reads as its traveller sees it, with its history and
 * conditions; each quote reads in full. Only what the account made or saved is read: the bookings, quotes and holds it made,
 * the favourites it saved, and the receipts of its bookings.
 */
export class TravellerExport {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
    private readonly payments: BookingPayments,
    private readonly quotes: Quotes,
    private readonly holds: Holds,
    private readonly favourites: Favourites,
  ) {}

  async of(account: Account): Promise<TravellerExportBody> {
    const travellerId = account.id;

    const exported: ExportedBooking[] = [];
    for (const booking of await this.bookings.mine(travellerId)) {
      exported.push({
        ...booking,
        payment: await this.payments.of(booking),
        history: await this.bookings.history(booking.id, travellerId),
        conditions: await this.bookings.conditions(booking.id, travellerId),
      });
    }

    const quotes: Quote[] = [];
    for (const summary of await this.quotes.mine(travellerId)) {
      quotes.push(await this.quotes.get(summary.id, travellerId));
    }

    return {
      account: { id: account.id, email: account.email, roles: account.roles },
      bookings: exported,
      quotes,
      holds: await this.holds.mine(travellerId),
      favourites: await this.favourites.mine(travellerId),
      receipts: await receiptsOf(this.database, travellerId),
    };
  }
}
