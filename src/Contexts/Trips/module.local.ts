import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';
import {
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingDatesChangedIntegrationEvent,
  BookingDeclinedIntegrationEvent,
  BookingRequestExpiredIntegrationEvent,
  BookingRequestedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { BookingRequestWithdrawnIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingRequestWithdrawnIntegrationEvents';

import { CreateTripCommandEvent } from '@Contexts/Trips/Application/Commands/CreateTrip/CreateTripCommandEvent';
import { CreateTripCommandHandler } from '@Contexts/Trips/Application/Commands/CreateTrip/CreateTripCommandHandler';
import { ChangeTripCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeTrip/ChangeTripCommandEvent';
import { ChangeTripCommandHandler } from '@Contexts/Trips/Application/Commands/ChangeTrip/ChangeTripCommandHandler';
import { DeleteTripCommandEvent } from '@Contexts/Trips/Application/Commands/DeleteTrip/DeleteTripCommandEvent';
import { DeleteTripCommandHandler } from '@Contexts/Trips/Application/Commands/DeleteTrip/DeleteTripCommandHandler';
import { AddStageCommandEvent } from '@Contexts/Trips/Application/Commands/AddStage/AddStageCommandEvent';
import { AddStageCommandHandler } from '@Contexts/Trips/Application/Commands/AddStage/AddStageCommandHandler';
import { ChangeStageCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeStage/ChangeStageCommandEvent';
import { RescheduleStageCommandEvent } from '@Contexts/Trips/Application/Commands/RescheduleStage/RescheduleStageCommandEvent';
import { RescheduleStageCommandHandler } from '@Contexts/Trips/Application/Commands/RescheduleStage/RescheduleStageCommandHandler';
import { GetTravelLegsQueryHandler } from '@Contexts/Trips/Application/Queries/GetTravelLegs/GetTravelLegsQueryHandler';
import { ITripRoutes } from '@Contexts/Trips/Application/Ports/ITripRoutes';
import { NoTripRoutes } from '@Contexts/Trips/Infrastructure/NoTripRoutes';
import { ITripTesters } from '@Contexts/Trips/Application/Ports/ITripTesters';
import { NoTripTesters } from '@Contexts/Trips/Infrastructure/NoTripTesters';
import { PreviewStageMoveQueryHandler } from '@Contexts/Trips/Application/Queries/PreviewStageMove/PreviewStageMoveQueryHandler';
import { ChangeStageCommandHandler } from '@Contexts/Trips/Application/Commands/ChangeStage/ChangeStageCommandHandler';
import { RemoveStageCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveStage/RemoveStageCommandEvent';
import { RemoveStageCommandHandler } from '@Contexts/Trips/Application/Commands/RemoveStage/RemoveStageCommandHandler';
import { AttachBookingCommandEvent } from '@Contexts/Trips/Application/Commands/AttachBooking/AttachBookingCommandEvent';
import { AttachBookingCommandHandler } from '@Contexts/Trips/Application/Commands/AttachBooking/AttachBookingCommandHandler';
import { DetachBookingCommandEvent } from '@Contexts/Trips/Application/Commands/DetachBooking/DetachBookingCommandEvent';
import { DetachBookingCommandHandler } from '@Contexts/Trips/Application/Commands/DetachBooking/DetachBookingCommandHandler';
import { AddVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/AddVisits/AddVisitsCommandEvent';
import { AddVisitsCommandHandler } from '@Contexts/Trips/Application/Commands/AddVisits/AddVisitsCommandHandler';
import { ChangeVisitCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeVisit/ChangeVisitCommandEvent';
import { ChangeVisitCommandHandler } from '@Contexts/Trips/Application/Commands/ChangeVisit/ChangeVisitCommandHandler';
import { MarkVisitDoneCommandEvent } from '@Contexts/Trips/Application/Commands/MarkVisitDone/MarkVisitDoneCommandEvent';
import { MarkVisitDoneCommandHandler } from '@Contexts/Trips/Application/Commands/MarkVisitDone/MarkVisitDoneCommandHandler';
import { RemindVisitCommandEvent } from '@Contexts/Trips/Application/Commands/RemindVisit/RemindVisitCommandEvent';
import { RemindVisitCommandHandler } from '@Contexts/Trips/Application/Commands/RemindVisit/RemindVisitCommandHandler';
import { RemindVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/RemindVisits/RemindVisitsCommandEvent';
import { RemindVisitsCommandHandler } from '@Contexts/Trips/Application/Commands/RemindVisits/RemindVisitsCommandHandler';
import { VisitReminderDueHandler } from '@Contexts/Trips/Application/Events/VisitReminderDueHandler';
import { VisitReminderDueEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';
import { BoundariesVisitTimeZones } from '@Contexts/Trips/Infrastructure/BoundariesVisitTimeZones';
import { RemoveVisitCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveVisit/RemoveVisitCommandEvent';
import { RemoveVisitCommandHandler } from '@Contexts/Trips/Application/Commands/RemoveVisit/RemoveVisitCommandHandler';
import { SuggestVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/SuggestVisits/SuggestVisitsCommandEvent';
import { SuggestVisitsCommandHandler } from '@Contexts/Trips/Application/Commands/SuggestVisits/SuggestVisitsCommandHandler';
import { KeepSuggestionCommandEvent } from '@Contexts/Trips/Application/Commands/KeepSuggestion/KeepSuggestionCommandEvent';
import { KeepSuggestionCommandHandler } from '@Contexts/Trips/Application/Commands/KeepSuggestion/KeepSuggestionCommandHandler';
import { PassProposalCommandEvent } from '@Contexts/Trips/Application/Commands/PassProposal/PassProposalCommandEvent';
import { PassProposalCommandHandler } from '@Contexts/Trips/Application/Commands/PassProposal/PassProposalCommandHandler';
import { PassActivityCommandEvent } from '@Contexts/Trips/Application/Commands/PassActivity/PassActivityCommandEvent';
import { PassActivityCommandHandler } from '@Contexts/Trips/Application/Commands/PassActivity/PassActivityCommandHandler';
import { PassSuggestionCommandEvent } from '@Contexts/Trips/Application/Commands/PassSuggestion/PassSuggestionCommandEvent';
import { PassSuggestionCommandHandler } from '@Contexts/Trips/Application/Commands/PassSuggestion/PassSuggestionCommandHandler';
import { JoinTripCommandEvent } from '@Contexts/Trips/Application/Commands/JoinTrip/JoinTripCommandEvent';
import { JoinTripCommandHandler } from '@Contexts/Trips/Application/Commands/JoinTrip/JoinTripCommandHandler';
import { LeaveTripCommandEvent } from '@Contexts/Trips/Application/Commands/LeaveTrip/LeaveTripCommandEvent';
import { LeaveTripCommandHandler } from '@Contexts/Trips/Application/Commands/LeaveTrip/LeaveTripCommandHandler';
import { RemoveTripMemberCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveTripMember/RemoveTripMemberCommandEvent';
import { RemoveTripMemberCommandHandler } from '@Contexts/Trips/Application/Commands/RemoveTripMember/RemoveTripMemberCommandHandler';
import { RenewInvitationCommandEvent } from '@Contexts/Trips/Application/Commands/RenewInvitation/RenewInvitationCommandEvent';
import { RenewInvitationCommandHandler } from '@Contexts/Trips/Application/Commands/RenewInvitation/RenewInvitationCommandHandler';
import { RenewTripCalendarLinkCommandEvent } from '@Contexts/Trips/Application/Commands/RenewTripCalendarLink/RenewTripCalendarLinkCommandEvent';
import { RenewTripCalendarLinkCommandHandler } from '@Contexts/Trips/Application/Commands/RenewTripCalendarLink/RenewTripCalendarLinkCommandHandler';
import { SetJourneyEndsCommandEvent } from '@Contexts/Trips/Application/Commands/SetJourneyEnds/SetJourneyEndsCommandEvent';
import { SetJourneyEndsCommandHandler } from '@Contexts/Trips/Application/Commands/SetJourneyEnds/SetJourneyEndsCommandHandler';
import { CompanionInvitedHandler } from '@Contexts/Trips/Application/Events/CompanionInvitedHandler';
import { InviteCompanionCommandEvent } from '@Contexts/Trips/Application/Commands/InviteCompanion/InviteCompanionCommandEvent';
import { InviteCompanionCommandHandler } from '@Contexts/Trips/Application/Commands/InviteCompanion/InviteCompanionCommandHandler';
import { BookingRequestedIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingRequestedIntegrationEventHandler';
import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingCancelledIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingCancelledIntegrationEventHandler';
import { BookingDatesChangedIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingDatesChangedIntegrationEventHandler';
import { BookingDeclinedIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingDeclinedIntegrationEventHandler';
import { BookingRequestExpiredIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingRequestExpiredIntegrationEventHandler';
import { BookingRequestWithdrawnIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingRequestWithdrawnIntegrationEventHandler';
import { GetMyTripsQueryHandler } from '@Contexts/Trips/Application/Queries/GetMyTrips/GetMyTripsQueryHandler';
import { GetTripQueryHandler } from '@Contexts/Trips/Application/Queries/GetTrip/GetTripQueryHandler';
import { GetTripInvitationQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripInvitation/GetTripInvitationQueryHandler';
import { GetSharedTripQueryHandler } from '@Contexts/Trips/Application/Queries/GetSharedTrip/GetSharedTripQueryHandler';
import { ReviewTripCommandEvent } from '@Contexts/Trips/Application/Commands/ReviewTrip/ReviewTripCommandEvent';
import { ReviewTripCommandHandler } from '@Contexts/Trips/Application/Commands/ReviewTrip/ReviewTripCommandHandler';
import { ShareTripCommandEvent } from '@Contexts/Trips/Application/Commands/ShareTrip/ShareTripCommandEvent';
import { ShareTripCommandHandler } from '@Contexts/Trips/Application/Commands/ShareTrip/ShareTripCommandHandler';
import { UnshareTripCommandEvent } from '@Contexts/Trips/Application/Commands/UnshareTrip/UnshareTripCommandEvent';
import { UnshareTripCommandHandler } from '@Contexts/Trips/Application/Commands/UnshareTrip/UnshareTripCommandHandler';
import { GetTripCalendarLinkQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripCalendarLink/GetTripCalendarLinkQueryHandler';
import { GetTripNowQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripNow/GetTripNowQueryHandler';
import { ExportTripCalendarQueryHandler } from '@Contexts/Trips/Application/Queries/ExportTripCalendar/ExportTripCalendarQueryHandler';
import { ITripBookings } from '@Contexts/Trips/Application/Ports/ITripBookings';
import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';
import { ITripWeather } from '@Contexts/Trips/Application/Ports/ITripWeather';
import { ITripEvents } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { ITripPictures } from '@Contexts/Trips/Application/Ports/ITripPictures';
import { ITripSights } from '@Contexts/Trips/Application/Ports/ITripSights';
import { GetStageSightsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageSights/GetStageSightsQueryHandler';
import { GetStageEventsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageEvents/GetStageEventsQueryHandler';
import { AddAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/AddAgendaEntry/AddAgendaEntryCommandEvent';
import { AddAgendaEntryCommandHandler } from '@Contexts/Trips/Application/Commands/AddAgendaEntry/AddAgendaEntryCommandHandler';
import { ChangeAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeAgendaEntry/ChangeAgendaEntryCommandEvent';
import { ChangeAgendaEntryCommandHandler } from '@Contexts/Trips/Application/Commands/ChangeAgendaEntry/ChangeAgendaEntryCommandHandler';
import { RemoveAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveAgendaEntry/RemoveAgendaEntryCommandEvent';
import { RemoveAgendaEntryCommandHandler } from '@Contexts/Trips/Application/Commands/RemoveAgendaEntry/RemoveAgendaEntryCommandHandler';
import { AttachAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/AttachAgendaEntry/AttachAgendaEntryCommandEvent';
import { AttachAgendaEntryCommandHandler } from '@Contexts/Trips/Application/Commands/AttachAgendaEntry/AttachAgendaEntryCommandHandler';
import { DetachVisitCommandEvent } from '@Contexts/Trips/Application/Commands/DetachVisit/DetachVisitCommandEvent';
import { DetachVisitCommandHandler } from '@Contexts/Trips/Application/Commands/DetachVisit/DetachVisitCommandHandler';
import { RenewAgendaCalendarLinkCommandEvent } from '@Contexts/Trips/Application/Commands/RenewAgendaCalendarLink/RenewAgendaCalendarLinkCommandEvent';
import { RenewAgendaCalendarLinkCommandHandler } from '@Contexts/Trips/Application/Commands/RenewAgendaCalendarLink/RenewAgendaCalendarLinkCommandHandler';
import { ReturnAgendaVisitsOnTripDeletedHandler } from '@Contexts/Trips/Application/Events/ReturnAgendaVisitsOnTripDeletedHandler';
import { GetMyAgendaQueryHandler } from '@Contexts/Trips/Application/Queries/GetMyAgenda/GetMyAgendaQueryHandler';
import { GetWalkPlacesQueryHandler } from '@Contexts/Trips/Application/Queries/GetWalkPlaces/GetWalkPlacesQueryHandler';
import { ITripFeatures } from '@Contexts/Trips/Application/Ports/ITripFeatures';
import { OpenTripFeatures } from '@Contexts/Trips/Infrastructure/OpenTripFeatures';
import { SearchActivitiesQueryHandler } from '@Contexts/Trips/Application/Queries/SearchActivities/SearchActivitiesQueryHandler';
import { GetAgendaCalendarLinkQueryHandler } from '@Contexts/Trips/Application/Queries/GetAgendaCalendarLink/GetAgendaCalendarLinkQueryHandler';
import { ExportAgendaCalendarQueryHandler } from '@Contexts/Trips/Application/Queries/ExportAgendaCalendar/ExportAgendaCalendarQueryHandler';
import { CompanionInvitedEvent, TripDeletedEvent, VisitRemovedEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';
import { PostgresAgendas } from '@Contexts/Trips/Infrastructure/PostgresAgendas';
import { PostgresVisitGuides } from '@Contexts/Trips/Infrastructure/PostgresVisitGuides';
import { PostgresVisitGuideQueries } from '@Contexts/Trips/Infrastructure/PostgresVisitGuideQueries';
import { SaveVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/SaveVisitGuide/SaveVisitGuideCommandEvent';
import { SaveVisitGuideCommandHandler } from '@Contexts/Trips/Application/Commands/SaveVisitGuide/SaveVisitGuideCommandHandler';
import { StartVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/StartVisitGuide/StartVisitGuideCommandEvent';
import { StartVisitGuideCommandHandler } from '@Contexts/Trips/Application/Commands/StartVisitGuide/StartVisitGuideCommandHandler';
import { CompleteVisitGuideStepCommandEvent } from '@Contexts/Trips/Application/Commands/CompleteVisitGuideStep/CompleteVisitGuideStepCommandEvent';
import { CompleteVisitGuideStepCommandHandler } from '@Contexts/Trips/Application/Commands/CompleteVisitGuideStep/CompleteVisitGuideStepCommandHandler';
import { ResetVisitGuideProgressCommandEvent } from '@Contexts/Trips/Application/Commands/ResetVisitGuideProgress/ResetVisitGuideProgressCommandEvent';
import { ResetVisitGuideProgressCommandHandler } from '@Contexts/Trips/Application/Commands/ResetVisitGuideProgress/ResetVisitGuideProgressCommandHandler';
import { ForgetGuideProgressOnGuideRemovedHandler } from '@Contexts/Trips/Application/Events/ForgetGuideProgressOnGuideRemovedHandler';
import { VisitGuideRemovedEvent, VisitGuideVoicedEvent } from '@Contexts/Trips/Domain/VisitGuide/VisitGuideEvents';
import { VisitGuideVoicedHandler } from '@Contexts/Trips/Application/Events/VisitGuideVoicedHandler';
import {
  PostgresGuideProgress,
  PostgresGuideProgressQueries,
} from '@Contexts/Trips/Infrastructure/PostgresGuideProgress';
import { RemoveVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveVisitGuide/RemoveVisitGuideCommandEvent';
import { RemoveVisitGuideCommandHandler } from '@Contexts/Trips/Application/Commands/RemoveVisitGuide/RemoveVisitGuideCommandHandler';
import { GetVisitGuideQueryHandler } from '@Contexts/Trips/Application/Queries/GetVisitGuide/GetVisitGuideQueryHandler';
import {
  AgendaEntryAttachedEvent,
  AgendaEntryRemovedEvent,
  AgendaEntryReturnedEvent,
} from '@Contexts/Trips/Domain/Agenda/AgendaEvents';
import { SaveEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/SaveEntryGuide/SaveEntryGuideCommandEvent';
import { SaveEntryGuideCommandHandler } from '@Contexts/Trips/Application/Commands/SaveEntryGuide/SaveEntryGuideCommandHandler';
import { RemoveEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveEntryGuide/RemoveEntryGuideCommandEvent';
import { RemoveEntryGuideCommandHandler } from '@Contexts/Trips/Application/Commands/RemoveEntryGuide/RemoveEntryGuideCommandHandler';
import { StartEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/StartEntryGuide/StartEntryGuideCommandEvent';
import { StartEntryGuideCommandHandler } from '@Contexts/Trips/Application/Commands/StartEntryGuide/StartEntryGuideCommandHandler';
import { CompleteEntryGuideStepCommandEvent } from '@Contexts/Trips/Application/Commands/CompleteEntryGuideStep/CompleteEntryGuideStepCommandEvent';
import { CompleteEntryGuideStepCommandHandler } from '@Contexts/Trips/Application/Commands/CompleteEntryGuideStep/CompleteEntryGuideStepCommandHandler';
import { ResetEntryGuideProgressCommandEvent } from '@Contexts/Trips/Application/Commands/ResetEntryGuideProgress/ResetEntryGuideProgressCommandEvent';
import { ResetEntryGuideProgressCommandHandler } from '@Contexts/Trips/Application/Commands/ResetEntryGuideProgress/ResetEntryGuideProgressCommandHandler';
import { GetEntryGuideQueryHandler } from '@Contexts/Trips/Application/Queries/GetEntryGuide/GetEntryGuideQueryHandler';
import { MoveVisitGuideOnAgendaEntryAttachedHandler } from '@Contexts/Trips/Application/Events/MoveVisitGuideOnAgendaEntryAttachedHandler';
import { MoveVisitGuideOnAgendaEntryReturnedHandler } from '@Contexts/Trips/Application/Events/MoveVisitGuideOnAgendaEntryReturnedHandler';
import { RemoveEntryGuideOnEntryRemovedHandler } from '@Contexts/Trips/Application/Events/RemoveEntryGuideOnEntryRemovedHandler';
import { RemoveVisitGuideOnVisitRemovedHandler } from '@Contexts/Trips/Application/Events/RemoveVisitGuideOnVisitRemovedHandler';
import { RemoveVisitGuidesOnTripDeletedHandler } from '@Contexts/Trips/Application/Events/RemoveVisitGuidesOnTripDeletedHandler';
import { ShareVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/ShareVisitGuide/ShareVisitGuideCommandEvent';
import { ShareVisitGuideCommandHandler } from '@Contexts/Trips/Application/Commands/ShareVisitGuide/ShareVisitGuideCommandHandler';
import { UnshareVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/UnshareVisitGuide/UnshareVisitGuideCommandEvent';
import { UnshareVisitGuideCommandHandler } from '@Contexts/Trips/Application/Commands/UnshareVisitGuide/UnshareVisitGuideCommandHandler';
import { TakeSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/TakeSharedGuide/TakeSharedGuideCommandEvent';
import { TakeSharedGuideCommandHandler } from '@Contexts/Trips/Application/Commands/TakeSharedGuide/TakeSharedGuideCommandHandler';
import { LeaveSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/LeaveSharedGuide/LeaveSharedGuideCommandEvent';
import { LeaveSharedGuideCommandHandler } from '@Contexts/Trips/Application/Commands/LeaveSharedGuide/LeaveSharedGuideCommandHandler';
import { RateSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RateSharedGuide/RateSharedGuideCommandEvent';
import { RateSharedGuideCommandHandler } from '@Contexts/Trips/Application/Commands/RateSharedGuide/RateSharedGuideCommandHandler';
import { GetSharedGuidesQueryHandler } from '@Contexts/Trips/Application/Queries/GetSharedGuides/GetSharedGuidesQueryHandler';
import { PostgresGuideRatings, PostgresTakenGuides } from '@Contexts/Trips/Infrastructure/PostgresSharedGuides';
import { PostgresAgendaQueries } from '@Contexts/Trips/Infrastructure/PostgresAgendaQueries';
import { PostgresTripQueries } from '@Contexts/Trips/Infrastructure/PostgresTripQueries';
import { PostgresTrips } from '@Contexts/Trips/Infrastructure/PostgresTrips';
import { RandomTripSecrets } from '@Contexts/Trips/Infrastructure/RandomTripSecrets';
import { INarrationVoice } from '@Contexts/Trips/Application/Ports/INarrationVoice';
import { INarrationSounds } from '@Contexts/Trips/Application/Ports/INarrationSounds';
import { NoNarrationVoice } from '@Contexts/Trips/Infrastructure/NoNarrationVoice';
import { NoNarrationSounds } from '@Contexts/Trips/Infrastructure/StoredNarrationSounds';
import { VoiceVisitGuidesCommandEvent } from '@Contexts/Trips/Application/Commands/VoiceVisitGuides/VoiceVisitGuidesCommandEvent';
import { VoiceVisitGuidesCommandHandler } from '@Contexts/Trips/Application/Commands/VoiceVisitGuides/VoiceVisitGuidesCommandHandler';
import { RemoveGuideSoundsOnGuideRemovedHandler } from '@Contexts/Trips/Application/Events/RemoveGuideSoundsOnGuideRemovedHandler';

/**
 * Trips (ADR 179): a traveller's trip, kept and shared with their group, its stages and its visits, each member with a calendar link of
 * their own. It reads Booking and Listings through `bookings`, Accounts through `members`, the weather through `weather` (ADR 188), the events and the places to visit around a stage through `events` and `sights` (ADR 189), the legs between stages through `routes` (ADR 229), the test accounts through `testers` (ADR 230), the features reserved to chosen accounts through `features` (ADR 245), and
 * follows Booking's published facts. Beside the trips, each account's own agenda (ADR 193): the things to do kept without a trip,
 * attached to a trip and detached back.
 */
export function tripsWiring(
  database: PostgresDatabase,
  bookings: ITripBookings,
  members: ITripMembers,
  clock: Clock,
  site: string,
  weather: ITripWeather,
  events: ITripEvents,
  sights: ITripSights,
  pictures: ITripPictures,
  routes: ITripRoutes = new NoTripRoutes(),
  testers: ITripTesters = new NoTripTesters(),
  voice: INarrationVoice = new NoNarrationVoice(),
  sounds: INarrationSounds = new NoNarrationSounds(),
  features: ITripFeatures = new OpenTripFeatures(),
) {
  const trips = new PostgresTrips(database);
  const queries = new PostgresTripQueries(database);
  const secrets = new RandomTripSecrets();
  const agendas = new PostgresAgendas(database);
  const agendaQueries = new PostgresAgendaQueries(database);
  const guides = new PostgresVisitGuides(database);
  const guideQueries = new PostgresVisitGuideQueries(database);
  const progress = new PostgresGuideProgress(database);
  const progressQueries = new PostgresGuideProgressQueries(database);
  const taken = new PostgresTakenGuides(database);
  const ratings = new PostgresGuideRatings(database);
  const progressPorts = { trips, guides, taken, progress, clock };

  const module = new Module({
    name: 'Trips',
    commands: [
      { event: CreateTripCommandEvent, handlers: [new CreateTripCommandHandler(trips, secrets, clock)] },
      { event: ChangeTripCommandEvent, handlers: [new ChangeTripCommandHandler(trips, clock)] },
      { event: DeleteTripCommandEvent, handlers: [new DeleteTripCommandHandler(trips, clock)] },
      { event: AddStageCommandEvent, handlers: [new AddStageCommandHandler(trips, clock)] },
      { event: ChangeStageCommandEvent, handlers: [new ChangeStageCommandHandler(trips, clock)] },
      { event: RescheduleStageCommandEvent, handlers: [new RescheduleStageCommandHandler(trips, clock)] },
      { event: RemoveStageCommandEvent, handlers: [new RemoveStageCommandHandler(trips, clock)] },
      { event: AttachBookingCommandEvent, handlers: [new AttachBookingCommandHandler(trips, bookings, clock)] },
      { event: DetachBookingCommandEvent, handlers: [new DetachBookingCommandHandler(trips, clock)] },
      { event: AddVisitsCommandEvent, handlers: [new AddVisitsCommandHandler(trips, clock)] },
      { event: ChangeVisitCommandEvent, handlers: [new ChangeVisitCommandHandler(trips, clock, weather)] },
      { event: MarkVisitDoneCommandEvent, handlers: [new MarkVisitDoneCommandHandler(trips, clock)] },
      { event: RemindVisitCommandEvent, handlers: [new RemindVisitCommandHandler(trips, clock)] },
      {
        event: RemindVisitsCommandEvent,
        handlers: [new RemindVisitsCommandHandler(trips, new BoundariesVisitTimeZones(), clock)],
      },
      { event: RemoveVisitCommandEvent, handlers: [new RemoveVisitCommandHandler(trips, clock)] },
      { event: SuggestVisitsCommandEvent, handlers: [new SuggestVisitsCommandHandler(trips, clock)] },
      { event: KeepSuggestionCommandEvent, handlers: [new KeepSuggestionCommandHandler(trips, clock)] },
      { event: PassSuggestionCommandEvent, handlers: [new PassSuggestionCommandHandler(trips, clock)] },
      { event: PassProposalCommandEvent, handlers: [new PassProposalCommandHandler(trips, clock)] },
      { event: JoinTripCommandEvent, handlers: [new JoinTripCommandHandler(trips, secrets, clock)] },
      { event: LeaveTripCommandEvent, handlers: [new LeaveTripCommandHandler(trips, clock)] },
      { event: RemoveTripMemberCommandEvent, handlers: [new RemoveTripMemberCommandHandler(trips, clock)] },
      { event: InviteCompanionCommandEvent, handlers: [new InviteCompanionCommandHandler(trips, clock)] },
      { event: RenewInvitationCommandEvent, handlers: [new RenewInvitationCommandHandler(trips, secrets, clock)] },
      {
        event: RenewTripCalendarLinkCommandEvent,
        handlers: [new RenewTripCalendarLinkCommandHandler(trips, secrets, clock)],
      },
      // Each member's review of the trip, and its public link (the storm trip-review).
      { event: ReviewTripCommandEvent, handlers: [new ReviewTripCommandHandler(trips, clock)] },
      { event: ShareTripCommandEvent, handlers: [new ShareTripCommandHandler(trips, secrets, clock)] },
      { event: UnshareTripCommandEvent, handlers: [new UnshareTripCommandHandler(trips, clock)] },
      {
        event: SetJourneyEndsCommandEvent,
        handlers: [new SetJourneyEndsCommandHandler(trips, clock)],
      },
      { event: SaveVisitGuideCommandEvent, handlers: [new SaveVisitGuideCommandHandler(trips, guides, taken, clock)] },
      // A guide shared with the travellers who keep the same card, taken and rated by them (ADR 242).
      { event: ShareVisitGuideCommandEvent, handlers: [new ShareVisitGuideCommandHandler(trips, guides, clock)] },
      { event: UnshareVisitGuideCommandEvent, handlers: [new UnshareVisitGuideCommandHandler(trips, guides, clock)] },
      {
        event: TakeSharedGuideCommandEvent,
        handlers: [new TakeSharedGuideCommandHandler(trips, guides, taken, clock)],
      },
      { event: LeaveSharedGuideCommandEvent, handlers: [new LeaveSharedGuideCommandHandler(trips, taken, clock)] },
      {
        event: RateSharedGuideCommandEvent,
        handlers: [new RateSharedGuideCommandHandler(trips, taken, ratings, clock)],
      },
      { event: StartVisitGuideCommandEvent, handlers: [new StartVisitGuideCommandHandler(progressPorts)] },
      {
        event: CompleteVisitGuideStepCommandEvent,
        handlers: [new CompleteVisitGuideStepCommandHandler(progressPorts)],
      },
      {
        event: ResetVisitGuideProgressCommandEvent,
        handlers: [new ResetVisitGuideProgressCommandHandler(progressPorts)],
      },
      {
        event: RemoveVisitGuideCommandEvent,
        handlers: [new RemoveVisitGuideCommandHandler(trips, guides, taken, clock)],
      },
      // The guide of an entry of an agenda, its owner's alone (ADR 243).
      { event: SaveEntryGuideCommandEvent, handlers: [new SaveEntryGuideCommandHandler(agendas, guides, clock)] },
      { event: RemoveEntryGuideCommandEvent, handlers: [new RemoveEntryGuideCommandHandler(guides, clock)] },
      { event: StartEntryGuideCommandEvent, handlers: [new StartEntryGuideCommandHandler(progressPorts)] },
      {
        event: CompleteEntryGuideStepCommandEvent,
        handlers: [new CompleteEntryGuideStepCommandHandler(progressPorts)],
      },
      {
        event: ResetEntryGuideProgressCommandEvent,
        handlers: [new ResetEntryGuideProgressCommandHandler(progressPorts)],
      },
      // The jobs' sweep: the narrations the server's voice owes the guides are said, and their sounds kept (ADR 240).
      {
        event: VoiceVisitGuidesCommandEvent,
        handlers: [new VoiceVisitGuidesCommandHandler(guides, voice, sounds, clock)],
      },
      { event: AddAgendaEntryCommandEvent, handlers: [new AddAgendaEntryCommandHandler(agendas, secrets, clock)] },
      { event: PassActivityCommandEvent, handlers: [new PassActivityCommandHandler(agendas, secrets, clock)] },
      { event: ChangeAgendaEntryCommandEvent, handlers: [new ChangeAgendaEntryCommandHandler(agendas, clock)] },
      { event: RemoveAgendaEntryCommandEvent, handlers: [new RemoveAgendaEntryCommandHandler(agendas, clock)] },
      {
        event: AttachAgendaEntryCommandEvent,
        handlers: [new AttachAgendaEntryCommandHandler(agendas, trips, clock)],
      },
      { event: DetachVisitCommandEvent, handlers: [new DetachVisitCommandHandler(trips, agendas, secrets, clock)] },
      {
        event: RenewAgendaCalendarLinkCommandEvent,
        handlers: [new RenewAgendaCalendarLinkCommandHandler(agendas, secrets, clock)],
      },
    ],
    queries: [
      new GetMyTripsQueryHandler(queries),
      new GetTripQueryHandler(queries, guideQueries, progressQueries, bookings, members, site),
      new GetVisitGuideQueryHandler(queries, guideQueries, progressQueries, members),
      new GetSharedGuidesQueryHandler(queries, guideQueries, members),
      new GetEntryGuideQueryHandler(agendaQueries, guideQueries, progressQueries),
      new GetTripInvitationQueryHandler(queries),
      new GetSharedTripQueryHandler(queries, members),
      new GetTripCalendarLinkQueryHandler(queries),
      new PreviewStageMoveQueryHandler(queries),
      new GetTravelLegsQueryHandler(routes),
      new ExportTripCalendarQueryHandler(queries, clock),
      new GetTripNowQueryHandler(queries, guideQueries, progressQueries, bookings, weather, clock, testers),
      new GetStageEventsQueryHandler(queries, events, pictures, weather, clock),
      new GetStageSightsQueryHandler(queries, sights, pictures, weather, clock),
      new GetMyAgendaQueryHandler(agendaQueries, guideQueries, progressQueries, clock),
      new SearchActivitiesQueryHandler(agendaQueries, events, sights, pictures, weather, clock),
      new GetWalkPlacesQueryHandler(agendaQueries, sights, features),
      new GetAgendaCalendarLinkQueryHandler(agendaQueries),
      new ExportAgendaCalendarQueryHandler(agendaQueries, clock),
    ],
    domainEvents: [
      { event: CompanionInvitedEvent, handlers: [new CompanionInvitedHandler(site, members)] },
      { event: VisitGuideVoicedEvent, handlers: [new VisitGuideVoicedHandler(site)] },
      { event: VisitReminderDueEvent, handlers: [new VisitReminderDueHandler(site)] },
      {
        event: TripDeletedEvent,
        handlers: [
          new ReturnAgendaVisitsOnTripDeletedHandler(trips, agendas, secrets, clock),
          new RemoveVisitGuidesOnTripDeletedHandler(trips, guides, taken, clock),
        ],
      },
      { event: VisitRemovedEvent, handlers: [new RemoveVisitGuideOnVisitRemovedHandler(guides, taken, clock)] },
      // The guide of an entry follows it into a trip and back, and goes with it (ADR 243).
      {
        event: AgendaEntryAttachedEvent,
        handlers: [new MoveVisitGuideOnAgendaEntryAttachedHandler(guides, progress, clock)],
      },
      {
        event: AgendaEntryReturnedEvent,
        handlers: [new MoveVisitGuideOnAgendaEntryReturnedHandler(guides, progress, clock)],
      },
      { event: AgendaEntryRemovedEvent, handlers: [new RemoveEntryGuideOnEntryRemovedHandler(guides, clock)] },
      // A guide removed, every traveller's progress in it is forgotten (ADR 239) and its steps' sounds leave the store (ADR 240).
      {
        event: VisitGuideRemovedEvent,
        handlers: [
          new ForgetGuideProgressOnGuideRemovedHandler(progress),
          new RemoveGuideSoundsOnGuideRemovedHandler(sounds),
        ],
      },
    ],
    integrationEvents: [
      {
        event: BookingRequestedIntegrationEvent,
        handlers: [new BookingRequestedIntegrationEventHandler(trips, clock)],
      },
      {
        event: BookingConfirmedIntegrationEvent,
        handlers: [new BookingConfirmedIntegrationEventHandler(trips, clock)],
      },
      {
        event: BookingCancelledIntegrationEvent,
        handlers: [new BookingCancelledIntegrationEventHandler(trips, clock)],
      },
      {
        event: BookingRequestWithdrawnIntegrationEvent,
        handlers: [new BookingRequestWithdrawnIntegrationEventHandler(trips, clock)],
      },
      {
        event: BookingDeclinedIntegrationEvent,
        handlers: [new BookingDeclinedIntegrationEventHandler(trips, clock)],
      },
      {
        event: BookingRequestExpiredIntegrationEvent,
        handlers: [new BookingRequestExpiredIntegrationEventHandler(trips, clock)],
      },
      {
        event: BookingDatesChangedIntegrationEvent,
        handlers: [new BookingDatesChangedIntegrationEventHandler(trips, clock)],
      },
    ],
  });

  return { module };
}
