import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { MessageReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { MessageReportedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/MessageReportedIntegrationEventHandler';
import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { GetReportQueryHandler } from '@Contexts/Moderation/Application/Queries';
import { PostgresReportQueries, PostgresReports } from '@Contexts/Moderation/Infrastructure/PostgresReports';

/**
 * The Moderation context, wired to the database. A message Messaging says was reported opens a report, kept open for the
 * administrators; `administrators` answers, from Accounts, who one is.
 */
export function moderationWiring(database: PostgresDatabase, administrators: IAdministrators) {
  const reports = new PostgresReports(database);

  const module = new Module({
    name: 'Moderation',
    queries: [new GetReportQueryHandler(new PostgresReportQueries(database), administrators)],
    integrationEvents: [
      { event: MessageReportedIntegrationEvent, handlers: [new MessageReportedIntegrationEventHandler(reports)] },
    ],
  });

  return { module };
}
