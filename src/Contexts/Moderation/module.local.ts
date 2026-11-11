import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { MessageReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';
import { ReviewReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ReviewIntegrationEvents';

import { ReportListingCommandEvent } from '@Contexts/Moderation/Application/Commands/ReportListing/ReportListingCommandEvent';
import { ReportListingCommandHandler } from '@Contexts/Moderation/Application/Commands/ReportListing/ReportListingCommandHandler';
import { MessageReportedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/MessageReportedIntegrationEventHandler';
import { ReviewReportedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/ReviewReportedIntegrationEventHandler';
import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { IListingHosts } from '@Contexts/Moderation/Application/Ports/IListingHosts';
import { GetReportQueryHandler } from '@Contexts/Moderation/Application/Queries';
import { PostgresModerationCases } from '@Contexts/Moderation/Infrastructure/PostgresModerationCases';
import { PostgresReportQueries, PostgresReports } from '@Contexts/Moderation/Infrastructure/PostgresReports';
import { Clock } from '@SharedKernel/Application/Clock';

/**
 * The Moderation context, wired to the database. A message Messaging says was reported, or a review Reviews says was reported, opens
 * a report, kept open for the administrators; `administrators` answers, from Accounts, who one is. A listing is reported on its case
 * (ADR 65): `listings` answers whether the caller can see it and is its host or a member of its organisation, `clock` says when.
 */
export function moderationWiring(
  database: PostgresDatabase,
  administrators: IAdministrators,
  listings: IListingHosts,
  clock: Clock,
) {
  const reports = new PostgresReports(database);
  const cases = new PostgresModerationCases(database);

  const module = new Module({
    name: 'Moderation',
    commands: [
      {
        event: ReportListingCommandEvent,
        handlers: [new ReportListingCommandHandler(cases, listings, clock)],
      },
    ],
    queries: [new GetReportQueryHandler(new PostgresReportQueries(database), administrators)],
    integrationEvents: [
      { event: MessageReportedIntegrationEvent, handlers: [new MessageReportedIntegrationEventHandler(reports)] },
      { event: ReviewReportedIntegrationEvent, handlers: [new ReviewReportedIntegrationEventHandler(reports)] },
    ],
  });

  return { module };
}
