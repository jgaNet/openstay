import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { MarkConversationReadCommandEvent } from '@Contexts/Messaging/Application/Commands/MarkConversationRead/MarkConversationReadCommandEvent';
import { MarkConversationReadCommandHandler } from '@Contexts/Messaging/Application/Commands/MarkConversationRead/MarkConversationReadCommandHandler';
import { ReportMessageCommandEvent } from '@Contexts/Messaging/Application/Commands/ReportMessage/ReportMessageCommandEvent';
import { ReportMessageCommandHandler } from '@Contexts/Messaging/Application/Commands/ReportMessage/ReportMessageCommandHandler';
import { SendMessageCommandEvent } from '@Contexts/Messaging/Application/Commands/SendMessage/SendMessageCommandEvent';
import { SendMessageCommandHandler } from '@Contexts/Messaging/Application/Commands/SendMessage/SendMessageCommandHandler';
import { StartConversationCommandEvent } from '@Contexts/Messaging/Application/Commands/StartConversation/StartConversationCommandEvent';
import { StartConversationCommandHandler } from '@Contexts/Messaging/Application/Commands/StartConversation/StartConversationCommandHandler';
import { UploadAttachmentCommandEvent } from '@Contexts/Messaging/Application/Commands/UploadAttachment/UploadAttachmentCommandEvent';
import { UploadAttachmentCommandHandler } from '@Contexts/Messaging/Application/Commands/UploadAttachment/UploadAttachmentCommandHandler';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';
import { IPaidBookings } from '@Contexts/Messaging/Application/Ports/IPaidBookings';
import { ITravellerBookings } from '@Contexts/Messaging/Application/Ports/ITravellerBookings';
import { GetAttachmentQueryHandler } from '@Contexts/Messaging/Application/Queries/GetAttachment/GetAttachmentQueryHandler';
import { GetConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetConversation/GetConversationQueryHandler';
import { GetMyConversationsQueryHandler } from '@Contexts/Messaging/Application/Queries/GetMyConversations/GetMyConversationsQueryHandler';
import { GetUnreadMessagesQueryHandler } from '@Contexts/Messaging/Application/Queries/GetUnreadMessages/GetUnreadMessagesQueryHandler';
import { ConversationStartedHandler } from '@Contexts/Messaging/Application/Events/ConversationStartedHandler';
import { MessageReportedHandler } from '@Contexts/Messaging/Application/Events/MessageReportedHandler';
import { MessageSentHandler } from '@Contexts/Messaging/Application/Events/MessageSentHandler';
import { ReportUpheldIntegrationEventHandler } from '@Contexts/Messaging/Application/Events/ReportUpheldIntegrationEventHandler';
import {
  ConversationStartedEvent,
  MessageReportedEvent,
  MessageSentEvent,
} from '@Contexts/Messaging/Domain/Conversation/ConversationEvents';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { PostgresAttachmentFiles } from '@Contexts/Messaging/Infrastructure/PostgresAttachmentFiles';
import { PostgresConversationQueries } from '@Contexts/Messaging/Infrastructure/PostgresConversationQueries';
import { PostgresConversations } from '@Contexts/Messaging/Infrastructure/PostgresConversations';

/**
 * The Messaging context (ADR 54), wired to the database the application keeps its state in. `listings` answers whose listing it is
 * and what the caller is to it, `bookings` which bookings a traveller has of it, `paid` whether a stay of theirs was paid, `clock` what time it is
 * (request 57): the composition root gives the adapters over
 * Listings', Accounts' and Booking's read models.
 */
export function messagingWiring(
  database: PostgresDatabase,
  listings: IListingHosts,
  bookings: ITravellerBookings,
  paid: IPaidBookings,
  clock: Clock = () => new Date(),
): Module {
  const conversations = new PostgresConversations(database);
  const queries = new PostgresConversationQueries(database);
  const files = new PostgresAttachmentFiles(database);

  return new Module({
    name: 'Messaging',
    commands: [
      {
        event: StartConversationCommandEvent,
        handlers: [new StartConversationCommandHandler(conversations, listings, bookings, clock)],
      },
      { event: SendMessageCommandEvent, handlers: [new SendMessageCommandHandler(conversations, listings, clock)] },
      {
        event: MarkConversationReadCommandEvent,
        handlers: [new MarkConversationReadCommandHandler(conversations, listings)],
      },
      { event: ReportMessageCommandEvent, handlers: [new ReportMessageCommandHandler(conversations, listings)] },
      {
        event: UploadAttachmentCommandEvent,
        handlers: [new UploadAttachmentCommandHandler(conversations, listings, files)],
      },
    ],
    queries: [
      new GetConversationQueryHandler(queries, listings, paid),
      new GetMyConversationsQueryHandler(queries, listings),
      new GetUnreadMessagesQueryHandler(queries, listings),
      new GetAttachmentQueryHandler(queries, listings, files),
    ],
    domainEvents: [
      { event: ConversationStartedEvent, handlers: [new ConversationStartedHandler()] },
      { event: MessageReportedEvent, handlers: [new MessageReportedHandler()] },
      {
        event: MessageSentEvent,
        handlers: [new MessageSentHandler()],
      },
    ],
    integrationEvents: [
      {
        event: ReportUpheldIntegrationEvent,
        handlers: [new ReportUpheldIntegrationEventHandler(conversations)],
      },
    ],
  });
}
