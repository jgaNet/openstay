import type { Account } from './accounts';
import type { Booking, Bookings } from '../bookings/bookings';
import type { BookingConditions } from '../bookings/conditions';
import type { BookingEvent } from '../bookings/history';
import type { Quote, Quotes } from '../quotes/quotes';
import type { Hold, Holds } from '../holds/holds';
import type { Favourite, Favourites } from '../favourites/favourites';
import type { Receipt, Receipts } from '../payments/receipts';

/** A booking of the traveller, with each change of its state and each version of its conditions, oldest first. */
export interface TravellerBooking extends Booking {
  history: BookingEvent[];
  conditions: BookingConditions[];
}

/**
 * What OpenStay holds about a traveller, for the traveller alone: the account as it signs in (never its password), and what the
 * account made. Each part is what the traveller would read from the endpoint for it, so nothing here is about anyone else.
 */
export interface TravellerData {
  account: Account;
  bookings: TravellerBooking[];
  quotes: Quote[];
  holds: Hold[];
  favourites: Favourite[];
  receipts: Receipt[];
}

/** Gathers a traveller's data from the features that keep it. Each part is read the way its own endpoint reads it. */
export class TravellerDataExport {
  constructor(
    private readonly bookings: Bookings,
    private readonly quotes: Quotes,
    private readonly holds: Holds,
    private readonly favourites: Favourites,
    private readonly receipts: Receipts,
  ) {}

  /** Everything held about `actor`. Its parts are read one after another, so that no part is read through another's writes. */
  async of(actor: Account): Promise<TravellerData> {
    // Only the account's own fields: the account is never handed on whole, so a field added to it is not exported by accident.
    const account: Account = { id: actor.id, email: actor.email, roles: [...actor.roles] };

    const bookings: TravellerBooking[] = [];
    for (const booking of await this.bookings.listMine(actor)) {
      bookings.push({
        ...booking,
        history: await this.bookings.history(actor, booking.id),
        conditions: await this.bookings.conditions(actor, booking.id),
      });
    }

    const quotes: Quote[] = [];
    for (const summary of await this.quotes.listMine(actor)) {
      quotes.push(await this.quotes.read(actor, summary.id));
    }

    return {
      account,
      bookings,
      quotes,
      holds: await this.holds.listMine(actor),
      favourites: await this.favourites.listFor(actor),
      receipts: await this.receipts.listMine(actor),
    };
  }
}
