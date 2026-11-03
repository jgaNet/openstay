import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { BookingStaysToCome } from '@Contexts/Accounts/Infrastructure/Booking/BookingStaysToCome';
import { PostgresStaysToComeQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresStaysToComeQueries';

/**
 * The adapter closing an account asks Booking through, built here rather than in the Accounts wiring, for the same reason as
 * the traveller export's adapters: Booking imports Accounts' wiring, so Accounts' wiring importing Booking's would close a
 * cycle (docs/adr/0050-the-traveller-export.md, docs/adr/0051-closing-an-account.md).
 */
export const staysToCome = new BookingStaysToCome(new PostgresStaysToComeQueries(applicationDatabase));
