import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/Sqlite/SqliteUnitOfWork';

import { accountsSchema } from '@Contexts/Accounts/Infrastructure/Sqlite/accountsSchema';
import { listingsSchema } from '@Contexts/Listings/Infrastructure/Sqlite/listingsSchema';
import { favouritesSchema } from '@Contexts/Listings/Infrastructure/Sqlite/favouritesSchema';
import { calendarSchema } from '@Contexts/Booking/Infrastructure/Sqlite/calendarSchema';
import { quoteSchema } from '@Contexts/Booking/Infrastructure/Sqlite/quoteSchema';
import { bookingSchema } from '@Contexts/Booking/Infrastructure/Sqlite/bookingSchema';
import { holdSchema } from '@Contexts/Booking/Infrastructure/Sqlite/holdSchema';
import { payoutAccountSchema } from '@Contexts/Payments/Infrastructure/Sqlite/payoutAccountSchema';
import { paymentSchema } from '@Contexts/Payments/Infrastructure/Sqlite/paymentSchema';
import { payoutSchema } from '@Contexts/Payments/Infrastructure/Sqlite/payoutSchema';
import { statementSchema } from '@Contexts/Payments/Infrastructure/Sqlite/statementSchema';
import { touristTaxSchema } from '@Contexts/Payments/Infrastructure/Sqlite/touristTaxSchema';
import { providerEventSchema } from '@Contexts/Payments/Infrastructure/Sqlite/providerEventSchema';
import { deliverySchema } from '@Contexts/Notifications/Infrastructure/Sqlite/deliverySchema';

/**
 * The application's one database (docs/adr/0002-one-database-for-the-application.md): every context's
 * tables are created with it, so a request's unit of work writes to all of them in one transaction,
 * and the outbox of every context's events is the one table. DATABASE_PATH names the file.
 */
export const applicationDatabase = new SqliteDatabase(
  () => process.env.DATABASE_PATH || 'data/openstay.sqlite',
  [
    accountsSchema,
    listingsSchema,
    favouritesSchema,
    calendarSchema,
    quoteSchema,
    bookingSchema,
    holdSchema,
    deliverySchema,
    payoutAccountSchema,
    paymentSchema,
    payoutSchema,
    statementSchema,
    touristTaxSchema,
    providerEventSchema,
  ],
);

/** A unit of work for one request, over the application's database. */
export const newUnitOfWork = () => new SqliteUnitOfWork(applicationDatabase);
