import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  AppealConfirmedEvent,
  AppealReversedEvent,
  ReportDismissedEvent,
  ReportUpheldEvent,
} from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import {
  ConversationStartedIntegrationEvent,
  MessageReportedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';
import { ReviewReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ReviewIntegrationEvents';
import { PassportPhotoReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { ReportListingCommandEvent } from '@Contexts/Moderation/Application/Commands/ReportListing/ReportListingCommandEvent';
import { ReportListingCommandHandler } from '@Contexts/Moderation/Application/Commands/ReportListing/ReportListingCommandHandler';
import { ReportExperienceCommandEvent } from '@Contexts/Moderation/Application/Commands/ReportExperience/ReportExperienceCommandEvent';
import { ReportExperienceCommandHandler } from '@Contexts/Moderation/Application/Commands/ReportExperience/ReportExperienceCommandHandler';
import { DismissReportCommandEvent } from '@Contexts/Moderation/Application/Commands/DismissReport/DismissReportCommandEvent';
import { DismissReportCommandHandler } from '@Contexts/Moderation/Application/Commands/DismissReport/DismissReportCommandHandler';
import { UpholdReportCommandEvent } from '@Contexts/Moderation/Application/Commands/UpholdReport/UpholdReportCommandEvent';
import { UpholdReportCommandHandler } from '@Contexts/Moderation/Application/Commands/UpholdReport/UpholdReportCommandHandler';
import { BookingCancelledIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/BookingCancelledIntegrationEventHandler';
import { ConversationStartedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/ConversationStartedIntegrationEventHandler';
import { MessageReportedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/MessageReportedIntegrationEventHandler';
import { ReviewReportedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/ReviewReportedIntegrationEventHandler';
import { PassportPhotoReportedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/PassportPhotoReportedIntegrationEventHandler';
import { ReportUpheldHandler } from '@Contexts/Moderation/Application/Events/ReportUpheldHandler';
import { ReportUpheldDecisionHandler } from '@Contexts/Moderation/Application/Events/ReportUpheldDecisionHandler';
import { ReportDismissedHandler } from '@Contexts/Moderation/Application/Events/ReportDismissedHandler';
import { ReportUpheldToldHandler } from '@Contexts/Moderation/Application/Events/ReportUpheldToldHandler';
import { ReportDismissedToldHandler } from '@Contexts/Moderation/Application/Events/ReportDismissedToldHandler';
import { AppealConfirmedHandler } from '@Contexts/Moderation/Application/Events/AppealConfirmedHandler';
import { AppealReversedHandler } from '@Contexts/Moderation/Application/Events/AppealReversedHandler';
import { AppealReportCommandEvent } from '@Contexts/Moderation/Application/Commands/AppealReport/AppealReportCommandEvent';
import { AppealReportCommandHandler } from '@Contexts/Moderation/Application/Commands/AppealReport/AppealReportCommandHandler';
import { ConfirmAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ConfirmAppeal/ConfirmAppealCommandEvent';
import { ConfirmAppealCommandHandler } from '@Contexts/Moderation/Application/Commands/ConfirmAppeal/ConfirmAppealCommandHandler';
import { ReverseAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ReverseAppeal/ReverseAppealCommandEvent';
import { ReverseAppealCommandHandler } from '@Contexts/Moderation/Application/Commands/ReverseAppeal/ReverseAppealCommandHandler';
import { GetOpenAppealsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetOpenAppeals/GetOpenAppealsQueryHandler';
import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';
import { IListingHosts } from '@Contexts/Moderation/Application/Ports/IListingHosts';
import { IReportableExperiences } from '@Contexts/Moderation/Application/Ports/IReportableExperiences';
import { GetOpenReportsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetOpenReports/GetOpenReportsQueryHandler';
import { GetFlagsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetFlags/GetFlagsQueryHandler';
import { GetReportQueryHandler } from '@Contexts/Moderation/Application/Queries/GetReport/GetReportQueryHandler';
import { PostgresAccountWatches } from '@Contexts/Moderation/Infrastructure/PostgresAccountWatches';
import { PostgresFlagQueries } from '@Contexts/Moderation/Infrastructure/PostgresFlagQueries';
import { PostgresModerationCases } from '@Contexts/Moderation/Infrastructure/PostgresModerationCases';
import { PostgresReportQueries } from '@Contexts/Moderation/Infrastructure/PostgresReportQueries';
import { ApprovalGrantedIntegrationEventHandler } from '@Contexts/Moderation/Application/Events/ApprovalGrantedIntegrationEventHandler';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

/**
 * The Moderation context, wired to the database (ADR 66). The reports of a message, a review, a listing or an experience are kept on the case of their
 * subject; an administrator reads the queue, dismisses or upholds a report, and reads any report. `administrators` answers, from Accounts,
 * who one is; `listings` answers whether the caller can see a listing and is its host or a member of its organisation (ADR 65); `experiences` whether an experience is shown and whether the caller is on its
 * organiser side (ReportableExperiences, the experience-catalog storm); `clock`
 * says when a report is made and closed. `approvals` uses and gives back an administrator's approval of a dismissal or an upholding,
 * when an agent asks for one (ADR 117). Each account's watch counts its cancellations as a traveller (Booking's BookingCancelled) and the
 * first messages of the conversations it starts (Messaging's ConversationStarted), and flags it for the administrators (ADR 71).
 *
 * A decision is told to the people it concerns as ModerationDecided; the owner of an upheld subject appeals it once within six months,
 * and another administrator confirms or reverses it, a reversal said as ReportReversed to the contexts that give the subject back
 * (ADR 154).
 */
export function moderationWiring(
  database: PostgresDatabase,
  administrators: IAdministrators,
  listings: IListingHosts,
  clock: Clock,
  approvals: IApprovals,
  experiences: IReportableExperiences,
) {
  const cases = new PostgresModerationCases(database);
  const queries = new PostgresReportQueries(database);
  const watches = new PostgresAccountWatches(database);
  const flags = new PostgresFlagQueries(database);

  const module = new Module({
    name: 'Moderation',
    commands: [
      {
        event: ReportListingCommandEvent,
        handlers: [new ReportListingCommandHandler(cases, listings, clock)],
      },
      {
        event: ReportExperienceCommandEvent,
        handlers: [new ReportExperienceCommandHandler(cases, experiences, clock)],
      },
      {
        event: DismissReportCommandEvent,
        handlers: [new DismissReportCommandHandler(cases, administrators, clock, approvals)],
      },
      {
        event: UpholdReportCommandEvent,
        handlers: [new UpholdReportCommandHandler(cases, administrators, clock, approvals)],
      },
      { event: AppealReportCommandEvent, handlers: [new AppealReportCommandHandler(cases, clock)] },
      {
        event: ConfirmAppealCommandEvent,
        handlers: [new ConfirmAppealCommandHandler(cases, administrators, clock, approvals)],
      },
      {
        event: ReverseAppealCommandEvent,
        handlers: [new ReverseAppealCommandHandler(cases, administrators, clock, approvals)],
      },
    ],
    queries: [
      new GetReportQueryHandler(queries, administrators),
      new GetOpenReportsQueryHandler(queries, administrators),
      new GetOpenAppealsQueryHandler(queries, administrators),
      new GetFlagsQueryHandler(flags, administrators),
    ],
    domainEvents: [
      {
        event: ReportUpheldEvent,
        handlers: [new ReportUpheldHandler(), new ReportUpheldDecisionHandler(), new ReportUpheldToldHandler()],
      },
      { event: ReportDismissedEvent, handlers: [new ReportDismissedHandler(), new ReportDismissedToldHandler()] },
      { event: AppealConfirmedEvent, handlers: [new AppealConfirmedHandler()] },
      { event: AppealReversedEvent, handlers: [new AppealReversedHandler()] },
    ],
    integrationEvents: [
      {
        event: ApprovalGrantedIntegrationEvent,
        handlers: [new ApprovalGrantedIntegrationEventHandler(approvals, clock)],
      },
      { event: MessageReportedIntegrationEvent, handlers: [new MessageReportedIntegrationEventHandler(cases)] },
      { event: ReviewReportedIntegrationEvent, handlers: [new ReviewReportedIntegrationEventHandler(cases)] },
      {
        event: PassportPhotoReportedIntegrationEvent,
        handlers: [new PassportPhotoReportedIntegrationEventHandler(cases)],
      },
      { event: BookingCancelledIntegrationEvent, handlers: [new BookingCancelledIntegrationEventHandler(watches)] },
      {
        event: ConversationStartedIntegrationEvent,
        handlers: [new ConversationStartedIntegrationEventHandler(watches)],
      },
    ],
  });

  return { module };
}
