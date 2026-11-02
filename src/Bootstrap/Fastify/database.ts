import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';

import { accountsSchema } from '@Contexts/Accounts/Infrastructure/Postgres/accountsSchema';
import { listingsSchema } from '@Contexts/Listings/Infrastructure/Postgres/listingsSchema';
import { favouritesSchema } from '@Contexts/Listings/Infrastructure/Postgres/favouritesSchema';
import { calendarSchema } from '@Contexts/Booking/Infrastructure/Postgres/calendarSchema';
import { quoteSchema } from '@Contexts/Booking/Infrastructure/Postgres/quoteSchema';
import { bookingSchema } from '@Contexts/Booking/Infrastructure/Postgres/bookingSchema';
import { holdSchema } from '@Contexts/Booking/Infrastructure/Postgres/holdSchema';
import { payoutAccountSchema } from '@Contexts/Payments/Infrastructure/Postgres/payoutAccountSchema';
import { paymentSchema } from '@Contexts/Payments/Infrastructure/Postgres/paymentSchema';
import { payoutSchema } from '@Contexts/Payments/Infrastructure/Postgres/payoutSchema';
import { statementSchema } from '@Contexts/Payments/Infrastructure/Postgres/statementSchema';
import { receiptSchema } from '@Contexts/Payments/Infrastructure/Postgres/receiptSchema';
import { touristTaxSchema } from '@Contexts/Payments/Infrastructure/Postgres/touristTaxSchema';
import { providerEventSchema } from '@Contexts/Payments/Infrastructure/Postgres/providerEventSchema';
import { deliverySchema } from '@Contexts/Notifications/Infrastructure/Postgres/deliverySchema';
import { pricingSchema } from '@Contexts/Pricing/Infrastructure/Postgres/pricingSchema';

/**
 * The application's one database (docs/adr/0042-postgresql-one-database-a-schema-per-context.md): one PostgreSQL database
 * at DATABASE_URL, with a schema per context holding the tables that context gives, and the platform's schema with the
 * outbox, the inbox and the settings. Every request's unit of work writes to all of them in one transaction.
 */
export const applicationDatabase = new PostgresDatabase(() => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set: name the PostgreSQL database OpenStay keeps its state in');
  return url;
}, [
  { name: 'accounts', ddl: accountsSchema },
  { name: 'listings', ddl: [listingsSchema, favouritesSchema].join('\n') },
  { name: 'booking', ddl: [calendarSchema, quoteSchema, bookingSchema, holdSchema].join('\n') },
  { name: 'notifications', ddl: deliverySchema },
  { name: 'pricing', ddl: pricingSchema },
  {
    name: 'payments',
    ddl: [
      payoutAccountSchema,
      paymentSchema,
      payoutSchema,
      statementSchema,
      touristTaxSchema,
      providerEventSchema,
      receiptSchema,
    ].join('\n'),
  },
]);

/** A unit of work for one request, over the application's database. */
export const newUnitOfWork = () => new PostgresUnitOfWork(applicationDatabase);
