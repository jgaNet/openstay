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
import { ReportReversedIntegrationEventHandler } from '@Contexts/Messaging/Application/Events/ReportReversedIntegrationEventHandler';
import {
  ConversationStartedEvent,
  MessageReportedEvent,
  MessageSentEvent,
} from '@Contexts/Messaging/Domain/Conversation/ConversationEvents';
import {
  ReportReversedIntegrationEvent,
  ReportUpheldIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { PostgresAttachmentFiles } from '@Contexts/Messaging/Infrastructure/PostgresAttachmentFiles';
import { PostgresConversationQueries } from '@Contexts/Messaging/Infrastructure/PostgresConversationQueries';
import { PostgresConversations } from '@Contexts/Messaging/Infrastructure/PostgresConversations';
import { MessageAccountsCommandEvent } from '@Contexts/Messaging/Application/Commands/MessageAccounts/MessageAccountsCommandEvent';
import { MessageAccountsCommandHandler } from '@Contexts/Messaging/Application/Commands/MessageAccounts/MessageAccountsCommandHandler';
import { WriteToTeamCommandEvent } from '@Contexts/Messaging/Application/Commands/WriteToTeam/WriteToTeamCommandEvent';
import { WriteToTeamCommandHandler } from '@Contexts/Messaging/Application/Commands/WriteToTeam/WriteToTeamCommandHandler';
import { MarkTeamConversationReadCommandEvent } from '@Contexts/Messaging/Application/Commands/MarkTeamConversationRead/MarkTeamConversationReadCommandEvent';
import { MarkTeamConversationReadCommandHandler } from '@Contexts/Messaging/Application/Commands/MarkTeamConversationRead/MarkTeamConversationReadCommandHandler';
import { GetMyTeamConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetMyTeamConversation/GetMyTeamConversationQueryHandler';
import { GetTeamConversationsQueryHandler } from '@Contexts/Messaging/Application/Queries/GetTeamConversations/GetTeamConversationsQueryHandler';
import { GetTeamConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetTeamConversation/GetTeamConversationQueryHandler';
import { CountAudienceQueryHandler } from '@Contexts/Messaging/Application/Queries/CountAudience/CountAudienceQueryHandler';
import { TeamMessageSentHandler } from '@Contexts/Messaging/Application/Events/TeamMessageSentHandler';
import { BroadcastSentHandler } from '@Contexts/Messaging/Application/Events/BroadcastSentHandler';
import { TeamMessageSentEvent } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationEvents';
import { BroadcastSentEvent } from '@Contexts/Messaging/Domain/Broadcast/BroadcastEvents';
import { IAccountDirectory } from '@Contexts/Messaging/Application/Ports/IAccountDirectory';
import { IHostAccounts } from '@Contexts/Messaging/Application/Ports/IHostAccounts';
import { ITravellerAccounts } from '@Contexts/Messaging/Application/Ports/ITravellerAccounts';
import { PostgresTeamConversations } from '@Contexts/Messaging/Infrastructure/PostgresTeamConversations';
import { PostgresTeamConversationQueries } from '@Contexts/Messaging/Infrastructure/PostgresTeamConversationQueries';
import { PostgresBroadcasts } from '@Contexts/Messaging/Infrastructure/PostgresBroadcasts';
import { IApprovals } from '@Contexts/Messaging/Application/Ports/IApprovals';
import { ApprovalGrantedIntegrationEventHandler } from '@Contexts/Messaging/Application/Events/ApprovalGrantedIntegrationEventHandler';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

/**
 * The Messaging context (ADR 54), wired to the database the application keeps its state in. `listings` answers whose listing it is
 * and what the caller is to it, `bookings` which bookings a traveller has of it, `paid` whether a stay of theirs was paid, `clock` what time it is
 * (request 57): the composition root gives the adapters over
 * Listings', Accounts' and Booking's read models. `team` answers, for the conversations with the Akoste team (ADR 133), who is an
 * administrator and which accounts an audience holds: every open account, every host, every traveller. `approvals` uses and gives back
 * an administrator's approval of a message to a group asked by an assistant (ADR 100).
 */
export function messagingWiring(
  database: PostgresDatabase,
  listings: IListingHosts,
  bookings: ITravellerBookings,
  paid: IPaidBookings,
  team: { accounts: IAccountDirectory; hosts: IHostAccounts; travellers: ITravellerAccounts },
  clock: Clock,
  approvals: IApprovals,
): Module {
  const conversations = new PostgresConversations(database);
  const queries = new PostgresConversationQueries(database);
  const files = new PostgresAttachmentFiles(database);
  const teamConversations = new PostgresTeamConversations(database);
  const teamQueries = new PostgresTeamConversationQueries(database);
  const broadcasts = new PostgresBroadcasts(database);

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
      { event: ReportMessageCommandEvent, handlers: [new ReportMessageCommandHandler(conversations, listings, clock)] },
      {
        event: UploadAttachmentCommandEvent,
        handlers: [new UploadAttachmentCommandHandler(conversations, listings, files)],
      },
      {
        event: MessageAccountsCommandEvent,
        handlers: [new MessageAccountsCommandHandler(broadcasts, teamConversations, team, clock, approvals)],
      },
      { event: WriteToTeamCommandEvent, handlers: [new WriteToTeamCommandHandler(teamConversations, clock)] },
      {
        event: MarkTeamConversationReadCommandEvent,
        handlers: [new MarkTeamConversationReadCommandHandler(teamConversations, team.accounts)],
      },
    ],
    queries: [
      new GetConversationQueryHandler(queries, listings, paid),
      new GetMyConversationsQueryHandler(queries, listings),
      new GetUnreadMessagesQueryHandler(queries, listings, teamQueries),
      new GetAttachmentQueryHandler(queries, listings, files),
      new GetMyTeamConversationQueryHandler(teamQueries),
      new GetTeamConversationsQueryHandler(teamQueries, team.accounts),
      new GetTeamConversationQueryHandler(teamQueries, team.accounts),
      new CountAudienceQueryHandler(team),
    ],
    domainEvents: [
      { event: ConversationStartedEvent, handlers: [new ConversationStartedHandler()] },
      { event: MessageReportedEvent, handlers: [new MessageReportedHandler()] },
      {
        event: MessageSentEvent,
        handlers: [new MessageSentHandler()],
      },
      { event: TeamMessageSentEvent, handlers: [new TeamMessageSentHandler()] },
      { event: BroadcastSentEvent, handlers: [new BroadcastSentHandler()] },
    ],
    integrationEvents: [
      {
        event: ReportUpheldIntegrationEvent,
        handlers: [new ReportUpheldIntegrationEventHandler(conversations)],
      },
      {
        event: ReportReversedIntegrationEvent,
        handlers: [new ReportReversedIntegrationEventHandler(conversations)],
      },
      {
        event: ApprovalGrantedIntegrationEvent,
        handlers: [new ApprovalGrantedIntegrationEventHandler(approvals, clock)],
      },
    ],
  });
}
