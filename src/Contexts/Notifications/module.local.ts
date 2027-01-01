import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  BookingAcceptedIntegrationEvent,
  BookingDeclinedIntegrationEvent,
  BookingRequestExpiredIntegrationEvent,
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingLapsedIntegrationEvent,
  PaymentReminderDueIntegrationEvent,
  BookingRequestedIntegrationEvent,
  StayPaidIntegrationEvent,
  ArrivalInstructionsDueIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { BookingRequestWithdrawnIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingRequestWithdrawnIntegrationEvents';
import { StayPaidIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/StayPaidIntegrationEventHandler';
import { ArrivalInstructionsDueIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/ArrivalInstructionsDueIntegrationEventHandler';
import { ArrivalNoticeOwing } from '@Contexts/Notifications/Domain/ArrivalNotice/ArrivalNoticeOwing';
import {
  AccountWelcomedIntegrationEvent,
  EmailChangedIntegrationEvent,
  EmailVerificationRequestedIntegrationEvent,
  PasswordChangedIntegrationEvent,
  PasswordResetRequestedIntegrationEvent,
  TermsAnnouncedIntegrationEvent,
  AccountSuspendedIntegrationEvent,
  AccountReinstatedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import { ModerationDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { ListingReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';
import { ModerationNoticeOwing } from '@Contexts/Notifications/Domain/ModerationNotice/ModerationNoticeOwing';
import { ModerationDecidedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/ModerationDecidedIntegrationEventHandler';
import { AccountSuspendedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/AccountSuspendedIntegrationEventHandler';
import { AccountReinstatedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/AccountReinstatedIntegrationEventHandler';
import { ListingReinstatedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/ListingReinstatedIntegrationEventHandler';
import { TermsAnnouncedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/TermsAnnouncedIntegrationEventHandler';
import { TermsNoticeOwing } from '@Contexts/Notifications/Domain/TermsNotice/TermsNoticeOwing';
import { AccountInvitedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/AccountInvitedIntegrationEventHandler';
import { AccountInvitedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountInvitationIntegrationEvents';
import { PasswordResetRequestedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/PasswordResetRequestedIntegrationEventHandler';
import { PasswordChangedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/PasswordChangedIntegrationEventHandler';
import { EmailChangedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/EmailChangedIntegrationEventHandler';
import { PasswordNoticeOwing } from '@Contexts/Notifications/Domain/PasswordNotice/PasswordNoticeOwing';
import { AccountWelcomedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/AccountWelcomedIntegrationEventHandler';
import { WelcomeNoticeOwing } from '@Contexts/Notifications/Domain/WelcomeNotice/WelcomeNoticeOwing';
import { CalendarConflictFoundIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import {
  OutsideCalendarAnsweringAgainIntegrationEvent,
  OutsideCalendarStoppedAnsweringIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ListingCalendarIntegrationEvents';
import { GuideVoicedNoticeOwing } from '@Contexts/Notifications/Domain/GuideNotice/GuideVoicedNoticeOwing';
import { VisitGuideVoicedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/VisitGuideVoicedIntegrationEventHandler';
import {
  VisitGuideVoicedIntegrationEvent,
  VisitReminderDueIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';
import { VisitReminderNoticeOwing } from '@Contexts/Notifications/Domain/VisitReminderNotice/VisitReminderNoticeOwing';
import { VisitReminderDueIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/VisitReminderDueIntegrationEventHandler';
import { OutsideCalendarNoticeOwing } from '@Contexts/Notifications/Domain/OutsideCalendarNotice/OutsideCalendarNoticeOwing';
import { OutsideCalendarStoppedAnsweringIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/OutsideCalendarStoppedAnsweringIntegrationEventHandler';
import { OutsideCalendarAnsweringAgainIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/OutsideCalendarAnsweringAgainIntegrationEventHandler';
import {
  MessageSentIntegrationEvent,
  TeamMessageSentIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';
import { AdministratorActingStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActingIntegrationEvents';

import { SetNoticePreferencesCommandEvent } from '@Contexts/Notifications/Application/Commands/SetNoticePreferences/SetNoticePreferencesCommandEvent';
import { SetNoticePreferencesCommandHandler } from '@Contexts/Notifications/Application/Commands/SetNoticePreferences/SetNoticePreferencesCommandHandler';
import { BookingAcceptedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingAcceptedIntegrationEventHandler';
import { BookingDeclinedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingDeclinedIntegrationEventHandler';
import { BookingRequestExpiredIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingRequestExpiredIntegrationEventHandler';
import { BookingRequestWithdrawnIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingRequestWithdrawnIntegrationEventHandler';
import { BookingCancelledIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingCancelledIntegrationEventHandler';
import { CalendarConflictFoundIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/CalendarConflictFoundIntegrationEventHandler';
import { BookingLapsedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingLapsedIntegrationEventHandler';
import { PaymentReminderDueIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/PaymentReminderDueIntegrationEventHandler';
import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingRequestedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingRequestedIntegrationEventHandler';
import { EmailVerificationRequestedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/EmailVerificationRequestedIntegrationEventHandler';
import { AdministratorActingStartedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/AdministratorActingStartedIntegrationEventHandler';
import { ActingNoticeOwing } from '@Contexts/Notifications/Domain/ActingNotice/ActingNoticeOwing';
import { MessageSentIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/MessageSentIntegrationEventHandler';
import { TeamMessageSentIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/TeamMessageSentIntegrationEventHandler';
import { GetNoticePreferencesQueryHandler } from '@Contexts/Notifications/Application/Queries/GetNoticePreferences/GetNoticePreferencesQueryHandler';
import { NoticeDelivery } from '@Contexts/Notifications/Application/NoticeDelivery';
import { IAdministrators } from '@Contexts/Notifications/Domain/Notice/Ports/IAdministrators';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';
import { INotificationSubjects } from '@Contexts/Notifications/Application/Ports/INotificationSubjects';
import { SettingProposalDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';
import { SettingProposalDecidedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/SettingProposalDecidedIntegrationEventHandler';
import { SettingProposalNoticeOwing } from '@Contexts/Notifications/Domain/SettingProposalNotice/SettingProposalNoticeOwing';
import { CalendarConflictNoticeOwing } from '@Contexts/Notifications/Domain/CalendarConflictNotice/CalendarConflictNoticeOwing';
import { EmailVerificationNoticeOwing } from '@Contexts/Notifications/Domain/EmailVerificationNotice/EmailVerificationNoticeOwing';
import { MessageNoticeOwing } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { PostgresNoticePreferenceQueries } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferenceQueries';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNoticeWindows } from '@Contexts/Notifications/Infrastructure/PostgresNoticeWindows';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { PostgresPushSubscriptions } from '@Contexts/Notifications/Infrastructure/PostgresPushSubscriptions';
import { INoticePush } from '@Contexts/Notifications/Application/Ports/INoticePush';
import { IPushKeyQueries } from '@Contexts/Notifications/Domain/PushSubscription/Ports/IPushKeyQueries';
import { NoPushKey } from '@Contexts/Notifications/Infrastructure/WebPushNoticePush';
import { SubscribeToPushCommandEvent } from '@Contexts/Notifications/Application/Commands/SubscribeToPush/SubscribeToPushCommandEvent';
import { SubscribeToPushCommandHandler } from '@Contexts/Notifications/Application/Commands/SubscribeToPush/SubscribeToPushCommandHandler';
import { UnsubscribeFromPushCommandEvent } from '@Contexts/Notifications/Application/Commands/UnsubscribeFromPush/UnsubscribeFromPushCommandEvent';
import { UnsubscribeFromPushCommandHandler } from '@Contexts/Notifications/Application/Commands/UnsubscribeFromPush/UnsubscribeFromPushCommandHandler';
import { GetPushKeyQueryHandler } from '@Contexts/Notifications/Application/Queries/GetPushKey/GetPushKeyQueryHandler';
import { Clock } from '@SharedKernel/Application/Clock';
import { MarkNotificationsReadCommandEvent } from '@Contexts/Notifications/Application/Commands/MarkNotificationsRead/MarkNotificationsReadCommandEvent';
import { MarkNotificationsReadCommandHandler } from '@Contexts/Notifications/Application/Commands/MarkNotificationsRead/MarkNotificationsReadCommandHandler';
import { GetMyNotificationsQueryHandler } from '@Contexts/Notifications/Application/Queries/GetMyNotifications/GetMyNotificationsQueryHandler';
import { PostgresNotificationInboxes } from '@Contexts/Notifications/Infrastructure/PostgresNotificationInboxes';
import { PostgresNotificationQueries } from '@Contexts/Notifications/Infrastructure/PostgresNotificationQueries';
import { MonthlyDonationInterruptedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';
import { MonthlyDonationInterruptedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/MonthlyDonationInterruptedIntegrationEventHandler';
import {
  InvoiceAwaitingHostIntegrationEvent,
  InvoiceIssuedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/InvoiceIntegrationEvents';
import { InvoiceAwaitingHostIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/InvoiceAwaitingHostIntegrationEventHandler';
import { InvoiceIssuedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/InvoiceIssuedIntegrationEventHandler';
import { InvoiceNoticeOwing } from '@Contexts/Notifications/Domain/InvoiceNotice/InvoiceNoticeOwing';
import { BankDetailsChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';
import { BankDetailsChangedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BankDetailsChangedIntegrationEventHandler';
import { BankDetailsNoticeOwing } from '@Contexts/Notifications/Domain/BankDetailsNotice/BankDetailsNoticeOwing';
import { HostDebtIncurredIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';
import { HostDebtIncurredIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/HostDebtIncurredIntegrationEventHandler';
import { HostDebtNoticeOwing } from '@Contexts/Notifications/Domain/HostDebtNotice/HostDebtNoticeOwing';
import { MonthlyDonationNoticeOwing } from '@Contexts/Notifications/Domain/MonthlyDonationNotice/MonthlyDonationNoticeOwing';
import { DepositNoticeOwing } from '@Contexts/Notifications/Domain/DepositNotice/DepositNoticeOwing';
import { TellingGivenUpNoticeOwing } from '@Contexts/Notifications/Domain/ChannelNotice/TellingGivenUpNoticeOwing';
import { TellingGivenUpIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/TellingGivenUpIntegrationEventHandler';
import { TellingGivenUpIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';
import { IOrganisationManagers } from '@Contexts/Notifications/Domain/Notice/Ports/IOrganisationManagers';
import { FeatureReservationEndingNoticeOwing } from '@Contexts/Notifications/Domain/ActivationNotice/FeatureReservationEndingNoticeOwing';
import { FeatureReservationEndingIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/FeatureReservationEndingIntegrationEventHandler';
import { FeatureReservationEndingIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActivationIntegrationEvents';
import { DepositHoldFailedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/DepositHoldFailedIntegrationEventHandler';
import { DepositHoldFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';

/** What a notification is about, read from nothing: every notification is shown alone (ADR 168), where no other context is wired. */
const NO_SUBJECTS: INotificationSubjects = {
  ofBooking: async () => null,
  ofListing: async () => null,
  ofConversation: async () => null,
};

/**
 * The Notifications context, wired to the database. Its notice preferences (request 75) are kept and read whether or not there is a
 * notification service: `module` holds their command and query, and is always registered. The notices are wired to `noticeService`
 * only (email over SMTP, or the outside service at `NOTIFY_URL`, as the composition root chooses): without one nothing is owed, nothing is stored and nothing is sent, so `reactions` and
 * `delivery` exist only with one. Every new booking and every new request owes its host one notice, from the facts Booking publishes;
 * every new message owes the other side of its conversation one notice per `messageNoticeWindowSeconds`, from the fact Messaging
 * publishes; a stay the platform cancelled owes its traveller one notice, from the fact Booking publishes. A kind an account has turned
 * off owes nothing (request 75). `delivery` offers the owed notices to the service until it accepts them, and the composition root runs
 * it on a timer (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md, docs/adr/0057-a-sent-message-is-announced-to-notifications-which-owes-the-notices.md).
 *
 * An email verification request owes its account one notice carrying the code, under the request's id, whatever the account's
 * preferences say: it is a security notice, and it exists only with the service, like the others.
 *
 * A calendar event that shares nights with a confirmed booking owes the listing's host one notice, under the conflict's id, from the
 * fact Booking publishes: once per conflict, and never switched off (feature 97). Without the service nothing is owed.
 *
 * An administrator of Akoste acting on an account owes the account one notice per start, under the session's id, whatever its
 * preferences say: with the audit log, it is the account's protection (ADR 125). Without the service nothing is owed.
 *
 * A monthly donation that lapsed owes its donor one notice, under the monthly donation's id, from the fact Sustainability publishes,
 * whatever the account's preferences say: the donor did not ask for it to end (ADR 139). Without the service nothing is owed.
 *
 * A version of the terms announced before it takes effect owes each account Accounts told one notice, in the app and by email, under
 * an id derived from the version's and the account's, whatever its preferences say (terms, article 4.2). Without the service nothing
 * is owed.
 *
 * A decision on a report owes each reporter a notice of its outcome and the owner of an upheld subject a notice of what was taken
 * away, why and until when to appeal; an appeal's answer is told to both; a suspension or a reinstatement of an account, or a
 * reinstatement of a listing, owes its holder a notice with the reason or the note. None is switched off by a preference (ADR 154).
 * Without the service nothing is owed.
 *
 * `reactions` is a module of its own because a module's name is its key in the application: it is named for the notices it owes.
 *
 * The devices an account subscribed to its push notices are kept whether or not there is a push channel, like the preferences (ADR
 * 129): `module` holds their two commands and the query of the key a browser subscribes with. With `push` (the composition root
 * builds one from the VAPID keys), `delivery` pushes each notice it records as accepted to its recipient's devices, once, and the key
 * is the channel's; without it the key is null, and nothing is pushed.
 */
export function notificationsWiring(
  database: PostgresDatabase,
  languages: IRecipientLanguages,
  noticeService: INoticeService | undefined,
  clock: Clock,
  messageNoticeWindowSeconds = 900,
  push?: INoticePush & IPushKeyQueries,
  administrators: IAdministrators = { ids: async () => [] },
  subjects: INotificationSubjects = NO_SUBJECTS,
  organisationManagers: IOrganisationManagers = { idsOf: async () => [] },
) {
  const preferences = new PostgresNoticePreferences(database);
  const preferenceQueries = new PostgresNoticePreferenceQueries(database);
  const notices = new PostgresNotices(database);
  const windows = new PostgresNoticeWindows(database);
  const owing = new NoticeOwing(notices, preferences, languages);
  const messageOwing = new MessageNoticeOwing(windows, notices, preferences, languages, messageNoticeWindowSeconds);
  const verificationOwing = new EmailVerificationNoticeOwing(notices, languages);
  const conflictOwing = new CalendarConflictNoticeOwing(notices, languages);
  const outsideCalendarOwing = new OutsideCalendarNoticeOwing(notices, languages);
  const guideVoicedOwing = new GuideVoicedNoticeOwing(notices, languages);
  const visitReminderOwing = new VisitReminderNoticeOwing(notices, languages);
  const settingProposalOwing = new SettingProposalNoticeOwing(notices, languages);
  const arrivalOwing = new ArrivalNoticeOwing(notices, languages);
  const actingOwing = new ActingNoticeOwing(notices, languages);
  const passwordOwing = new PasswordNoticeOwing(notices, languages);
  const welcomeOwing = new WelcomeNoticeOwing(notices, languages);
  const termsOwing = new TermsNoticeOwing(notices, languages);
  const moderationOwing = new ModerationNoticeOwing(notices, languages);
  const monthlyDonationOwing = new MonthlyDonationNoticeOwing(notices, languages);
  const depositOwing = new DepositNoticeOwing(notices, languages);
  const tellingGivenUpOwing = new TellingGivenUpNoticeOwing(notices, languages);
  const featureReservationEndingOwing = new FeatureReservationEndingNoticeOwing(notices, languages);
  const invoiceOwing = new InvoiceNoticeOwing(notices, languages);
  const bankDetailsOwing = new BankDetailsNoticeOwing(notices, languages);
  const hostDebtOwing = new HostDebtNoticeOwing(notices, languages);
  const subscriptions = new PostgresPushSubscriptions(database);
  const inboxes = new PostgresNotificationInboxes(database);
  const notificationQueries = new PostgresNotificationQueries(database);

  const module = new Module({
    name: 'Notifications',
    commands: [
      {
        event: SetNoticePreferencesCommandEvent,
        handlers: [new SetNoticePreferencesCommandHandler(preferences)],
      },
      {
        event: SubscribeToPushCommandEvent,
        handlers: [new SubscribeToPushCommandHandler(subscriptions, clock)],
      },
      {
        event: UnsubscribeFromPushCommandEvent,
        handlers: [new UnsubscribeFromPushCommandHandler(subscriptions, clock)],
      },
      {
        event: MarkNotificationsReadCommandEvent,
        handlers: [new MarkNotificationsReadCommandHandler(inboxes, notificationQueries)],
      },
    ],
    queries: [
      new GetNoticePreferencesQueryHandler(preferenceQueries),
      new GetPushKeyQueryHandler(push ?? new NoPushKey()),
      new GetMyNotificationsQueryHandler(notificationQueries, subjects),
    ],
  });

  const reactions = new Module({
    name: 'Notifications notices',
    integrationEvents: [
      {
        event: BookingConfirmedIntegrationEvent,
        handlers: [new BookingConfirmedIntegrationEventHandler(owing, clock)],
      },
      {
        event: BookingLapsedIntegrationEvent,
        handlers: [new BookingLapsedIntegrationEventHandler(owing)],
      },
      {
        event: PaymentReminderDueIntegrationEvent,
        handlers: [new PaymentReminderDueIntegrationEventHandler(owing, clock)],
      },
      {
        event: BookingRequestedIntegrationEvent,
        handlers: [new BookingRequestedIntegrationEventHandler(owing)],
      },
      {
        event: BookingAcceptedIntegrationEvent,
        handlers: [new BookingAcceptedIntegrationEventHandler(owing)],
      },
      {
        event: BookingDeclinedIntegrationEvent,
        handlers: [new BookingDeclinedIntegrationEventHandler(owing)],
      },
      {
        event: BookingRequestWithdrawnIntegrationEvent,
        handlers: [new BookingRequestWithdrawnIntegrationEventHandler(owing)],
      },
      {
        event: BookingRequestExpiredIntegrationEvent,
        handlers: [new BookingRequestExpiredIntegrationEventHandler(owing)],
      },
      {
        event: BookingCancelledIntegrationEvent,
        handlers: [new BookingCancelledIntegrationEventHandler(owing)],
      },
      {
        event: StayPaidIntegrationEvent,
        handlers: [new StayPaidIntegrationEventHandler(arrivalOwing)],
      },
      {
        event: ArrivalInstructionsDueIntegrationEvent,
        handlers: [new ArrivalInstructionsDueIntegrationEventHandler(arrivalOwing)],
      },
      {
        event: MessageSentIntegrationEvent,
        handlers: [new MessageSentIntegrationEventHandler(messageOwing, clock)],
      },
      {
        event: TeamMessageSentIntegrationEvent,
        handlers: [new TeamMessageSentIntegrationEventHandler(messageOwing, administrators, clock)],
      },
      {
        event: EmailVerificationRequestedIntegrationEvent,
        handlers: [new EmailVerificationRequestedIntegrationEventHandler(verificationOwing)],
      },
      {
        event: PasswordResetRequestedIntegrationEvent,
        handlers: [new PasswordResetRequestedIntegrationEventHandler(passwordOwing)],
      },
      { event: AccountInvitedIntegrationEvent, handlers: [new AccountInvitedIntegrationEventHandler(passwordOwing)] },
      {
        event: PasswordChangedIntegrationEvent,
        handlers: [new PasswordChangedIntegrationEventHandler(passwordOwing)],
      },
      // A changed email owes the address it left the notice that tells it (ADR 155).
      {
        event: EmailChangedIntegrationEvent,
        handlers: [new EmailChangedIntegrationEventHandler(passwordOwing)],
      },
      // The welcome stamp owes the account the welcome email (ADR 145).
      {
        event: AccountWelcomedIntegrationEvent,
        handlers: [new AccountWelcomedIntegrationEventHandler(welcomeOwing)],
      },
      // A version of the terms announced before it takes effect owes each account told one notice (terms, article 4.2).
      {
        event: TermsAnnouncedIntegrationEvent,
        handlers: [new TermsAnnouncedIntegrationEventHandler(termsOwing)],
      },
      // A decision on a report owes each person it concerns a notice, and a suspension or a reinstatement its holder, whatever
      // their preferences say (ADR 154).
      {
        event: ModerationDecidedIntegrationEvent,
        handlers: [new ModerationDecidedIntegrationEventHandler(moderationOwing)],
      },
      {
        event: AccountSuspendedIntegrationEvent,
        handlers: [new AccountSuspendedIntegrationEventHandler(moderationOwing)],
      },
      {
        event: AccountReinstatedIntegrationEvent,
        handlers: [new AccountReinstatedIntegrationEventHandler(moderationOwing)],
      },
      {
        event: ListingReinstatedIntegrationEvent,
        handlers: [new ListingReinstatedIntegrationEventHandler(moderationOwing)],
      },
      {
        event: CalendarConflictFoundIntegrationEvent,
        handlers: [new CalendarConflictFoundIntegrationEventHandler(conflictOwing)],
      },
      // An outside calendar that stopped answering, and its first read after, owe the host one notice each (calendar-sync-health).
      {
        event: OutsideCalendarStoppedAnsweringIntegrationEvent,
        handlers: [new OutsideCalendarStoppedAnsweringIntegrationEventHandler(outsideCalendarOwing)],
      },
      {
        event: VisitGuideVoicedIntegrationEvent,
        handlers: [new VisitGuideVoicedIntegrationEventHandler(guideVoicedOwing)],
      },
      {
        event: VisitReminderDueIntegrationEvent,
        handlers: [new VisitReminderDueIntegrationEventHandler(visitReminderOwing)],
      },
      {
        event: OutsideCalendarAnsweringAgainIntegrationEvent,
        handlers: [new OutsideCalendarAnsweringAgainIntegrationEventHandler(outsideCalendarOwing)],
      },
      {
        event: AdministratorActingStartedIntegrationEvent,
        handlers: [new AdministratorActingStartedIntegrationEventHandler(actingOwing)],
      },
      {
        event: SettingProposalDecidedIntegrationEvent,
        handlers: [new SettingProposalDecidedIntegrationEventHandler(settingProposalOwing)],
      },
      {
        event: MonthlyDonationInterruptedIntegrationEvent,
        handlers: [new MonthlyDonationInterruptedIntegrationEventHandler(monthlyDonationOwing)],
      },
      {
        event: DepositHoldFailedIntegrationEvent,
        handlers: [new DepositHoldFailedIntegrationEventHandler(depositOwing)],
      },
      {
        event: TellingGivenUpIntegrationEvent,
        handlers: [new TellingGivenUpIntegrationEventHandler(tellingGivenUpOwing, organisationManagers)],
      },
      {
        event: FeatureReservationEndingIntegrationEvent,
        handlers: [
          new FeatureReservationEndingIntegrationEventHandler(featureReservationEndingOwing, organisationManagers),
        ],
      },
      {
        event: InvoiceAwaitingHostIntegrationEvent,
        handlers: [new InvoiceAwaitingHostIntegrationEventHandler(invoiceOwing)],
      },
      {
        event: InvoiceIssuedIntegrationEvent,
        handlers: [new InvoiceIssuedIntegrationEventHandler(invoiceOwing)],
      },
      {
        event: BankDetailsChangedIntegrationEvent,
        handlers: [new BankDetailsChangedIntegrationEventHandler(bankDetailsOwing)],
      },
      {
        event: HostDebtIncurredIntegrationEvent,
        handlers: [new HostDebtIncurredIntegrationEventHandler(hostDebtOwing)],
      },
    ],
  });

  if (!noticeService) return { module, reactions: undefined, delivery: undefined };
  const pushing = push ? { channel: push, subscriptions } : undefined;
  return { module, reactions, delivery: new NoticeDelivery(notices, noticeService, clock, pushing) };
}
