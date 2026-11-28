import { Module } from '@Architecture/Application';
import { Clock } from '@SharedKernel/Application/Clock';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { AdministratorDecidedIntegrationEventHandler } from '@Contexts/Backoffice/Application/Events/AdministratorDecidedIntegrationEventHandler';
import { IBookingCounts } from '@Contexts/Backoffice/Application/Ports/IBookingCounts';
import { IPaymentCounts } from '@Contexts/Backoffice/Application/Ports/IPaymentCounts';
import { IReportCounts } from '@Contexts/Backoffice/Application/Ports/IReportCounts';
import { ISupportCounts } from '@Contexts/Backoffice/Application/Ports/ISupportCounts';
import { GetDashboardQueryHandler } from '@Contexts/Backoffice/Application/Queries/GetDashboard/GetDashboardQueryHandler';
import { IAdministrators } from '@Contexts/Backoffice/Application/Ports/IAdministrators';
import { GetAuditEntriesQueryHandler } from '@Contexts/Backoffice/Application/Queries/GetAuditEntries/GetAuditEntriesQueryHandler';
import { PostgresAuditEntries } from '@Contexts/Backoffice/Infrastructure/PostgresAuditEntries';
import { PostgresAuditEntryQueries } from '@Contexts/Backoffice/Infrastructure/PostgresAuditEntryQueries';

/**
 * The Backoffice context, wired to the database (ADR 70). Every administrator decision another context announces is written once, as
 * an audit entry nothing changes; an administrator reads the entries about one subject, and the dashboard of what waits (feature 99). `administrators` answers, from Accounts, who one is.
 */
export function backofficeWiring(
  database: PostgresDatabase,
  administrators: IAdministrators,
  bookings: IBookingCounts,
  payments: IPaymentCounts,
  reports: IReportCounts,
  support: ISupportCounts,
  clock: Clock,
) {
  const entries = new PostgresAuditEntries(database);
  const queries = new PostgresAuditEntryQueries(database);

  const module = new Module({
    name: 'Backoffice',
    queries: [
      new GetAuditEntriesQueryHandler(queries, administrators),
      new GetDashboardQueryHandler(bookings, payments, reports, support, administrators, clock),
    ],
    integrationEvents: [
      {
        event: AdministratorDecidedIntegrationEvent,
        handlers: [new AdministratorDecidedIntegrationEventHandler(entries)],
      },
    ],
  });

  return { module };
}
