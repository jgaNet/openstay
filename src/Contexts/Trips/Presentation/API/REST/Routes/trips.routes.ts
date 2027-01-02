import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyTripsController } from '@Contexts/Trips/Presentation/API/REST/Controllers/FastifyTripsController';
import {
  AddAgendaEntryBodySchema,
  AgendaCalendarLinkResSchema,
  AgendaQuerySchema,
  AttachAgendaEntryBodySchema,
  ChangeAgendaEntryBodySchema,
  EntryParamsSchema,
  GetAgendaResSchema,
  SearchActivitiesQuerySchema,
  GetWalkPlacesQuerySchema,
  GetWalkPlacesResSchema,
  SearchActivitiesResSchema,
  AddStageBodySchema,
  AddVisitsBodySchema,
  AttachBookingBodySchema,
  CalendarLinkResSchema,
  CalendarParamsSchema,
  ChangeStageBodySchema,
  SetJourneyEndsBodySchema,
  PreviewStageMoveQuerySchema,
  PreviewStageMoveResSchema,
  RescheduleStageBodySchema,
  TravelLegsQuerySchema,
  TravelLegsResSchema,
  ChangeTripBodySchema,
  ChangeVisitBodySchema,
  MarkVisitDoneBodySchema,
  RemindVisitBodySchema,
  CreateTripBodySchema,
  ExportTripCalendarResSchema,
  GetTripInvitationResSchema,
  GetTripNowResSchema,
  GetTripResSchema,
  InvitationParamsSchema,
  InvitationResSchema,
  InviteCompanionBodySchema,
  KeepSuggestionBodySchema,
  JoinTripResSchema,
  ListTripsResSchema,
  MemberParamsSchema,
  StageParamsSchema,
  StageEventsQuerySchema,
  StageEventsResSchema,
  StageSightsResSchema,
  SuggestionParamsSchema,
  ProposalParamsSchema,
  ActivityParamsSchema,
  SuggestVisitsBodySchema,
  TripParamsSchema,
  VisitParamsSchema,
  GetVisitGuideResSchema,
  SaveVisitGuideBodySchema,
  StartVisitGuideBodySchema,
  GetSharedGuidesResSchema,
  TakeSharedGuideBodySchema,
  RateSharedGuideBodySchema,
  CompleteVisitGuideStepBodySchema,
  ReviewTripBodySchema,
  SharedTripParamsSchema,
  GetSharedTripResSchema,
} from '@Contexts/Trips/Presentation/API/REST/Routes/trips.routes.schema';

/** Mounted at the root, with the full path: a trip, its stages, its visits, its members, its invitation and its calendars (ADR 179). */
export const tripRoutes = function (
  fastify: FastifyInstance,
  { tripsModule, api }: { tripsModule: Module; api?: () => string },
  done: () => void,
) {
  const trips = new FastifyTripsController({ module: tripsModule, api });
  const tags = ['trips'];

  fastify.post('/trips', { schema: { tags, body: CreateTripBodySchema } }, trips.createTrip.bind(trips));
  fastify.get('/trips/mine', { schema: { tags, response: ListTripsResSchema } }, trips.listMyTrips.bind(trips));
  fastify.get(
    '/trips/:id',
    { schema: { tags, params: TripParamsSchema, response: GetTripResSchema } },
    trips.getTrip.bind(trips),
  );
  fastify.get(
    '/trips/:id/now',
    {
      schema: {
        tags,
        params: TripParamsSchema,
        querystring: { type: 'object', properties: { asOf: { type: 'string' } } },
        response: GetTripNowResSchema,
      },
    },
    trips.getTripNow.bind(trips),
  );
  fastify.patch(
    '/trips/:id',
    { schema: { tags, params: TripParamsSchema, body: ChangeTripBodySchema } },
    trips.changeTrip.bind(trips),
  );
  fastify.delete('/trips/:id', { schema: { tags, params: TripParamsSchema } }, trips.deleteTrip.bind(trips));

  fastify.post(
    '/trips/:id/stages',
    { schema: { tags, params: TripParamsSchema, body: AddStageBodySchema } },
    trips.addStage.bind(trips),
  );
  fastify.patch(
    '/trips/:id/stages/:stageId',
    { schema: { tags, params: StageParamsSchema, body: ChangeStageBodySchema } },
    trips.changeStage.bind(trips),
  );
  fastify.get(
    '/travel-legs',
    { schema: { tags, querystring: TravelLegsQuerySchema, response: TravelLegsResSchema } },
    trips.getTravelLegs.bind(trips),
  );
  fastify.post(
    '/trips/:id/stages/:stageId/reschedule',
    { schema: { tags, params: StageParamsSchema, body: RescheduleStageBodySchema } },
    trips.rescheduleStage.bind(trips),
  );
  fastify.get(
    '/trips/:id/stages/:stageId/reschedule/preview',
    {
      schema: {
        tags,
        params: StageParamsSchema,
        querystring: PreviewStageMoveQuerySchema,
        response: PreviewStageMoveResSchema,
      },
    },
    trips.previewStageMove.bind(trips),
  );
  fastify.delete(
    '/trips/:id/stages/:stageId',
    { schema: { tags, params: StageParamsSchema } },
    trips.removeStage.bind(trips),
  );
  fastify.get(
    '/trips/:id/stages/:stageId/events',
    {
      schema: { tags, params: StageParamsSchema, querystring: StageEventsQuerySchema, response: StageEventsResSchema },
    },
    trips.getStageEvents.bind(trips),
  );
  fastify.get(
    '/trips/:id/stages/:stageId/sights',
    {
      schema: { tags, params: StageParamsSchema, querystring: StageEventsQuerySchema, response: StageSightsResSchema },
    },
    trips.getStageSights.bind(trips),
  );
  fastify.post(
    '/trips/:id/stages/:stageId/attach-booking',
    { schema: { tags, params: StageParamsSchema, body: AttachBookingBodySchema } },
    trips.attachBooking.bind(trips),
  );
  fastify.post(
    '/trips/:id/stages/:stageId/detach-booking',
    { schema: { tags, params: StageParamsSchema } },
    trips.detachBooking.bind(trips),
  );

  fastify.post(
    '/trips/:id/visits',
    { schema: { tags, params: TripParamsSchema, body: AddVisitsBodySchema } },
    trips.addVisits.bind(trips),
  );
  fastify.patch(
    '/trips/:id/visits/:visitId',
    { schema: { tags, params: VisitParamsSchema, body: ChangeVisitBodySchema } },
    trips.changeVisit.bind(trips),
  );
  fastify.put(
    '/trips/:id/visits/:visitId/done',
    { schema: { tags, params: VisitParamsSchema, body: MarkVisitDoneBodySchema } },
    trips.markVisitDone.bind(trips),
  );
  fastify.put(
    '/trips/:id/visits/:visitId/reminder',
    { schema: { tags, params: VisitParamsSchema, body: RemindVisitBodySchema } },
    trips.remindVisit.bind(trips),
  );
  fastify.get(
    '/trips/:id/visits/:visitId/guide',
    { schema: { tags, params: VisitParamsSchema, response: GetVisitGuideResSchema } },
    trips.getVisitGuide.bind(trips),
  );
  fastify.put(
    '/trips/:id/visits/:visitId/guide',
    { schema: { tags, params: VisitParamsSchema, body: SaveVisitGuideBodySchema } },
    trips.saveVisitGuide.bind(trips),
  );
  fastify.delete(
    '/trips/:id/visits/:visitId/guide',
    { schema: { tags, params: VisitParamsSchema } },
    trips.removeVisitGuide.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/start',
    { schema: { tags, params: VisitParamsSchema, body: StartVisitGuideBodySchema } },
    trips.startVisitGuide.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/complete-step',
    { schema: { tags, params: VisitParamsSchema, body: CompleteVisitGuideStepBodySchema } },
    trips.completeVisitGuideStep.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/reset',
    { schema: { tags, params: VisitParamsSchema } },
    trips.resetVisitGuideProgress.bind(trips),
  );
  // A guide shared with the travellers who keep the same card, taken and rated by them (ADR 242).
  fastify.get(
    '/trips/:id/visits/:visitId/shared-guides',
    { schema: { tags, params: VisitParamsSchema, response: GetSharedGuidesResSchema } },
    trips.getSharedGuides.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/share',
    { schema: { tags, params: VisitParamsSchema } },
    trips.shareVisitGuide.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/unshare',
    { schema: { tags, params: VisitParamsSchema } },
    trips.unshareVisitGuide.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/take',
    { schema: { tags, params: VisitParamsSchema, body: TakeSharedGuideBodySchema } },
    trips.takeSharedGuide.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/leave',
    { schema: { tags, params: VisitParamsSchema } },
    trips.leaveSharedGuide.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/guide/rate',
    { schema: { tags, params: VisitParamsSchema, body: RateSharedGuideBodySchema } },
    trips.rateSharedGuide.bind(trips),
  );
  fastify.delete(
    '/trips/:id/visits/:visitId',
    { schema: { tags, params: VisitParamsSchema } },
    trips.removeVisit.bind(trips),
  );

  fastify.post(
    '/trips/:id/suggestions',
    { schema: { tags, params: TripParamsSchema, body: SuggestVisitsBodySchema } },
    trips.suggestVisits.bind(trips),
  );
  fastify.post(
    '/trips/:id/suggestions/:suggestionId/keep',
    { schema: { tags, params: SuggestionParamsSchema, body: KeepSuggestionBodySchema } },
    trips.keepSuggestion.bind(trips),
  );
  fastify.post(
    '/trips/:id/suggestions/:suggestionId/pass',
    { schema: { tags, params: SuggestionParamsSchema } },
    trips.passSuggestion.bind(trips),
  );
  fastify.post(
    '/trips/:id/stages/:stageId/proposals/:proposalId/pass',
    { schema: { tags, params: ProposalParamsSchema } },
    trips.passProposal.bind(trips),
  );

  fastify.post('/trips/:id/leave', { schema: { tags, params: TripParamsSchema } }, trips.leaveTrip.bind(trips));
  fastify.post(
    '/trips/:id/members/:accountId/remove',
    { schema: { tags, params: MemberParamsSchema } },
    trips.removeMember.bind(trips),
  );
  fastify.post(
    '/trips/:id/invitation/send',
    { schema: { tags, params: TripParamsSchema, body: InviteCompanionBodySchema } },
    trips.inviteCompanion.bind(trips),
  );
  fastify.post(
    '/trips/:id/invitation/renew',
    { schema: { tags, params: TripParamsSchema, response: InvitationResSchema } },
    trips.renewInvitation.bind(trips),
  );
  fastify.get(
    '/trips/:id/calendar-link',
    { schema: { tags, params: TripParamsSchema, response: CalendarLinkResSchema } },
    trips.getCalendarLink.bind(trips),
  );
  fastify.patch(
    '/trips/:id/members/me',
    { schema: { tags, params: TripParamsSchema, body: SetJourneyEndsBodySchema } },
    trips.setJourneyEnds.bind(trips),
  );
  fastify.post(
    '/trips/:id/calendar-link/renew',
    { schema: { tags, params: TripParamsSchema, response: CalendarLinkResSchema } },
    trips.renewCalendarLink.bind(trips),
  );

  // Each member's review of the trip, and its public link (the storm trip-review).
  fastify.put(
    '/trips/:id/review',
    { schema: { tags, params: TripParamsSchema, body: ReviewTripBodySchema } },
    trips.reviewTrip.bind(trips),
  );
  fastify.put('/trips/:id/share', { schema: { tags, params: TripParamsSchema } }, trips.shareTrip.bind(trips));
  fastify.delete('/trips/:id/share', { schema: { tags, params: TripParamsSchema } }, trips.unshareTrip.bind(trips));
  fastify.get(
    '/trips/shared/:key',
    { schema: { tags, params: SharedTripParamsSchema, response: GetSharedTripResSchema } },
    trips.getSharedTrip.bind(trips),
  );

  fastify.get(
    '/trip-invitations/:invitation',
    { schema: { tags, params: InvitationParamsSchema, response: GetTripInvitationResSchema } },
    trips.getInvitation.bind(trips),
  );
  fastify.post(
    '/trip-invitations/:invitation/join',
    { schema: { tags, params: InvitationParamsSchema, response: JoinTripResSchema } },
    trips.joinTrip.bind(trips),
  );
  fastify.get(
    '/trip-calendars/:secret.ics',
    { schema: { tags, params: CalendarParamsSchema, response: ExportTripCalendarResSchema } },
    trips.exportCalendar.bind(trips),
  );

  // The caller's own agenda, beside their trips (ADR 193).
  const agendaTags = ['agenda'];
  fastify.get(
    '/agenda',
    { schema: { tags: agendaTags, querystring: AgendaQuerySchema, response: GetAgendaResSchema } },
    trips.getMyAgenda.bind(trips),
  );
  fastify.post(
    '/agenda/entries',
    { schema: { tags: agendaTags, body: AddAgendaEntryBodySchema } },
    trips.addAgendaEntry.bind(trips),
  );
  fastify.patch(
    '/agenda/entries/:entryId',
    { schema: { tags: agendaTags, params: EntryParamsSchema, body: ChangeAgendaEntryBodySchema } },
    trips.changeAgendaEntry.bind(trips),
  );
  fastify.delete(
    '/agenda/entries/:entryId',
    { schema: { tags: agendaTags, params: EntryParamsSchema } },
    trips.removeAgendaEntry.bind(trips),
  );
  fastify.post(
    '/agenda/entries/:entryId/attach',
    { schema: { tags: agendaTags, params: EntryParamsSchema, body: AttachAgendaEntryBodySchema } },
    trips.attachAgendaEntry.bind(trips),
  );
  // The guide of an entry of an agenda, its owner's alone (ADR 243).
  fastify.get(
    '/agenda/entries/:entryId/guide',
    { schema: { tags: agendaTags, params: EntryParamsSchema, response: GetVisitGuideResSchema } },
    trips.getEntryGuide.bind(trips),
  );
  fastify.put(
    '/agenda/entries/:entryId/guide',
    { schema: { tags: agendaTags, params: EntryParamsSchema, body: SaveVisitGuideBodySchema } },
    trips.saveEntryGuide.bind(trips),
  );
  fastify.delete(
    '/agenda/entries/:entryId/guide',
    { schema: { tags: agendaTags, params: EntryParamsSchema } },
    trips.removeEntryGuide.bind(trips),
  );
  fastify.post(
    '/agenda/entries/:entryId/guide/start',
    { schema: { tags: agendaTags, params: EntryParamsSchema, body: StartVisitGuideBodySchema } },
    trips.startEntryGuide.bind(trips),
  );
  fastify.post(
    '/agenda/entries/:entryId/guide/complete-step',
    { schema: { tags: agendaTags, params: EntryParamsSchema, body: CompleteVisitGuideStepBodySchema } },
    trips.completeEntryGuideStep.bind(trips),
  );
  fastify.post(
    '/agenda/entries/:entryId/guide/reset',
    { schema: { tags: agendaTags, params: EntryParamsSchema } },
    trips.resetEntryGuideProgress.bind(trips),
  );
  fastify.post(
    '/agenda/activities/:activityId/pass',
    { schema: { tags: agendaTags, params: ActivityParamsSchema } },
    trips.passActivity.bind(trips),
  );
  fastify.post(
    '/trips/:id/visits/:visitId/detach',
    { schema: { tags, params: VisitParamsSchema } },
    trips.detachVisit.bind(trips),
  );
  fastify.get(
    '/agenda/calendar-link',
    { schema: { tags: agendaTags, response: AgendaCalendarLinkResSchema } },
    trips.getAgendaCalendarLink.bind(trips),
  );
  fastify.post(
    '/agenda/calendar-link/renew',
    { schema: { tags: agendaTags, response: CalendarLinkResSchema } },
    trips.renewAgendaCalendarLink.bind(trips),
  );
  fastify.get(
    '/agenda-calendars/:secret.ics',
    { schema: { tags: agendaTags, params: CalendarParamsSchema, response: ExportTripCalendarResSchema } },
    trips.exportAgendaCalendar.bind(trips),
  );
  fastify.get(
    '/activities',
    { schema: { tags: agendaTags, querystring: SearchActivitiesQuerySchema, response: SearchActivitiesResSchema } },
    trips.searchActivities.bind(trips),
  );
  // The places a walk tells around the walker (ADR 245), reserved first to chosen accounts.
  fastify.get(
    '/walks/places',
    { schema: { tags: agendaTags, querystring: GetWalkPlacesQuerySchema, response: GetWalkPlacesResSchema } },
    trips.getWalkPlaces.bind(trips),
  );

  done();
};
