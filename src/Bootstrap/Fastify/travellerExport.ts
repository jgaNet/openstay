import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { BookingTravellerBookings } from '@Contexts/Accounts/Infrastructure/Booking/BookingTravellerBookings';
import { ListingsTravellerFavourites } from '@Contexts/Accounts/Infrastructure/Listings/ListingsTravellerFavourites';
import { PaymentsTravellerReceipts } from '@Contexts/Accounts/Infrastructure/Payments/PaymentsTravellerReceipts';
import { TravellerBookingExports } from '@Contexts/Booking/Infrastructure/Export/TravellerBookingExports';
import { PostgresBookingQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresBookingQueries';
import { PostgresHoldQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresHoldQueries';
import { PostgresQuoteQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresQuoteQueries';
import { PostgresFavouriteQueries } from '@Contexts/Listings/Infrastructure/Postgres/PostgresFavouriteQueries';
import { PostgresReceiptQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresReceiptQueries';

/**
 * The adapters the traveller export asks other contexts through, built here rather than in the Accounts wiring: Booking,
 * Listings and Payments each import Accounts' wiring, so Accounts' wiring importing theirs would close a cycle the module
 * graph cannot evaluate (docs/adr/0050-the-traveller-export.md). Each is built over the same read side its own context
 * serves, from the application's one database.
 */
export const travellerBookings = new BookingTravellerBookings(
  new TravellerBookingExports(
    new PostgresBookingQueries(applicationDatabase),
    new PostgresQuoteQueries(applicationDatabase),
    new PostgresHoldQueries(applicationDatabase),
  ),
);

export const travellerFavourites = new ListingsTravellerFavourites(new PostgresFavouriteQueries(applicationDatabase));

export const travellerReceipts = new PaymentsTravellerReceipts(new PostgresReceiptQueries(applicationDatabase));
