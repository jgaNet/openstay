import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { AddStageCommandEvent } from '@Contexts/Trips/Application/Commands/AddStage/AddStageCommandEvent';
import { AddVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/AddVisits/AddVisitsCommandEvent';
import { AttachBookingCommandEvent } from '@Contexts/Trips/Application/Commands/AttachBooking/AttachBookingCommandEvent';
import { ChangeStageCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeStage/ChangeStageCommandEvent';
import {
  RescheduleStageCommandEvent,
  RescheduleStagePayload,
} from '@Contexts/Trips/Application/Commands/RescheduleStage/RescheduleStageCommandEvent';
import { GetTravelLegsQueryHandler } from '@Contexts/Trips/Application/Queries/GetTravelLegs/GetTravelLegsQueryHandler';
import { PreviewStageMoveQueryHandler } from '@Contexts/Trips/Application/Queries/PreviewStageMove/PreviewStageMoveQueryHandler';
import { ChangeTripCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeTrip/ChangeTripCommandEvent';
import { ChangeVisitCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeVisit/ChangeVisitCommandEvent';
import { StartVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/StartVisitGuide/StartVisitGuideCommandEvent';
import { CompleteVisitGuideStepCommandEvent } from '@Contexts/Trips/Application/Commands/CompleteVisitGuideStep/CompleteVisitGuideStepCommandEvent';
import { ResetVisitGuideProgressCommandEvent } from '@Contexts/Trips/Application/Commands/ResetVisitGuideProgress/ResetVisitGuideProgressCommandEvent';
import { SaveVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/SaveVisitGuide/SaveVisitGuideCommandEvent';
import { RemoveVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveVisitGuide/RemoveVisitGuideCommandEvent';
import { GetVisitGuideQueryHandler } from '@Contexts/Trips/Application/Queries/GetVisitGuide/GetVisitGuideQueryHandler';
import { SaveEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/SaveEntryGuide/SaveEntryGuideCommandEvent';
import { RemoveEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveEntryGuide/RemoveEntryGuideCommandEvent';
import { StartEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/StartEntryGuide/StartEntryGuideCommandEvent';
import { CompleteEntryGuideStepCommandEvent } from '@Contexts/Trips/Application/Commands/CompleteEntryGuideStep/CompleteEntryGuideStepCommandEvent';
import { ResetEntryGuideProgressCommandEvent } from '@Contexts/Trips/Application/Commands/ResetEntryGuideProgress/ResetEntryGuideProgressCommandEvent';
import { GetEntryGuideQueryHandler } from '@Contexts/Trips/Application/Queries/GetEntryGuide/GetEntryGuideQueryHandler';
import { GetSharedGuidesQueryHandler } from '@Contexts/Trips/Application/Queries/GetSharedGuides/GetSharedGuidesQueryHandler';
import { ShareVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/ShareVisitGuide/ShareVisitGuideCommandEvent';
import { UnshareVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/UnshareVisitGuide/UnshareVisitGuideCommandEvent';
import { TakeSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/TakeSharedGuide/TakeSharedGuideCommandEvent';
import { LeaveSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/LeaveSharedGuide/LeaveSharedGuideCommandEvent';
import { RateSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RateSharedGuide/RateSharedGuideCommandEvent';
import { VisitGuideInput } from '@Contexts/Trips/Domain/VisitGuide/DTOs';
import { MarkVisitDoneCommandEvent } from '@Contexts/Trips/Application/Commands/MarkVisitDone/MarkVisitDoneCommandEvent';
import { RemindVisitCommandEvent } from '@Contexts/Trips/Application/Commands/RemindVisit/RemindVisitCommandEvent';
import { CreateTripCommandEvent } from '@Contexts/Trips/Application/Commands/CreateTrip/CreateTripCommandEvent';
import { DeleteTripCommandEvent } from '@Contexts/Trips/Application/Commands/DeleteTrip/DeleteTripCommandEvent';
import { DetachBookingCommandEvent } from '@Contexts/Trips/Application/Commands/DetachBooking/DetachBookingCommandEvent';
import { JoinTripCommandEvent } from '@Contexts/Trips/Application/Commands/JoinTrip/JoinTripCommandEvent';
import { LeaveTripCommandEvent } from '@Contexts/Trips/Application/Commands/LeaveTrip/LeaveTripCommandEvent';
import { RemoveTripMemberCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveTripMember/RemoveTripMemberCommandEvent';
import { RemoveStageCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveStage/RemoveStageCommandEvent';
import { RemoveVisitCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveVisit/RemoveVisitCommandEvent';
import { SuggestVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/SuggestVisits/SuggestVisitsCommandEvent';
import { KeepSuggestionCommandEvent } from '@Contexts/Trips/Application/Commands/KeepSuggestion/KeepSuggestionCommandEvent';
import { InviteCompanionCommandEvent } from '@Contexts/Trips/Application/Commands/InviteCompanion/InviteCompanionCommandEvent';
import { PassProposalCommandEvent } from '@Contexts/Trips/Application/Commands/PassProposal/PassProposalCommandEvent';
import { PassActivityCommandEvent } from '@Contexts/Trips/Application/Commands/PassActivity/PassActivityCommandEvent';
import { PassSuggestionCommandEvent } from '@Contexts/Trips/Application/Commands/PassSuggestion/PassSuggestionCommandEvent';
import { RenewInvitationCommandEvent } from '@Contexts/Trips/Application/Commands/RenewInvitation/RenewInvitationCommandEvent';
import { RenewTripCalendarLinkCommandEvent } from '@Contexts/Trips/Application/Commands/RenewTripCalendarLink/RenewTripCalendarLinkCommandEvent';
import { SetJourneyEndsCommandEvent } from '@Contexts/Trips/Application/Commands/SetJourneyEnds/SetJourneyEndsCommandEvent';
import { AddAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/AddAgendaEntry/AddAgendaEntryCommandEvent';
import { AttachAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/AttachAgendaEntry/AttachAgendaEntryCommandEvent';
import { ChangeAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeAgendaEntry/ChangeAgendaEntryCommandEvent';
import { DetachVisitCommandEvent } from '@Contexts/Trips/Application/Commands/DetachVisit/DetachVisitCommandEvent';
import { RemoveAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveAgendaEntry/RemoveAgendaEntryCommandEvent';
import { RenewAgendaCalendarLinkCommandEvent } from '@Contexts/Trips/Application/Commands/RenewAgendaCalendarLink/RenewAgendaCalendarLinkCommandEvent';
import { ExportAgendaCalendarQueryHandler } from '@Contexts/Trips/Application/Queries/ExportAgendaCalendar/ExportAgendaCalendarQueryHandler';
import { GetAgendaCalendarLinkQueryHandler } from '@Contexts/Trips/Application/Queries/GetAgendaCalendarLink/GetAgendaCalendarLinkQueryHandler';
import { GetMyAgendaQueryHandler } from '@Contexts/Trips/Application/Queries/GetMyAgenda/GetMyAgendaQueryHandler';
import { GetWalkPlacesQueryHandler } from '@Contexts/Trips/Application/Queries/GetWalkPlaces/GetWalkPlacesQueryHandler';
import { SearchActivitiesQueryHandler } from '@Contexts/Trips/Application/Queries/SearchActivities/SearchActivitiesQueryHandler';
import { AgendaEntryInput } from '@Contexts/Trips/Domain/Agenda/DTOs';
import { ExportTripCalendarQueryHandler } from '@Contexts/Trips/Application/Queries/ExportTripCalendar/ExportTripCalendarQueryHandler';
import { GetTripNowQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripNow/GetTripNowQueryHandler';
import { GetStageSightsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageSights/GetStageSightsQueryHandler';
import { GetStageEventsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageEvents/GetStageEventsQueryHandler';
import { GetMyTripsQueryHandler } from '@Contexts/Trips/Application/Queries/GetMyTrips/GetMyTripsQueryHandler';
import { GetTripCalendarLinkQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripCalendarLink/GetTripCalendarLinkQueryHandler';
import { GetTripInvitationQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripInvitation/GetTripInvitationQueryHandler';
import { GetTripQueryHandler } from '@Contexts/Trips/Application/Queries/GetTrip/GetTripQueryHandler';
import { GetSharedTripQueryHandler } from '@Contexts/Trips/Application/Queries/GetSharedTrip/GetSharedTripQueryHandler';
import { ReviewTripCommandEvent } from '@Contexts/Trips/Application/Commands/ReviewTrip/ReviewTripCommandEvent';
import { ShareTripCommandEvent } from '@Contexts/Trips/Application/Commands/ShareTrip/ShareTripCommandEvent';
import { UnshareTripCommandEvent } from '@Contexts/Trips/Application/Commands/UnshareTrip/UnshareTripCommandEvent';
import {
  BookedElsewhereInput,
  JourneyEndsInput,
  PlaceInput,
  StageInput,
  SuggestionInput,
  VisitInput,
} from '@Contexts/Trips/Domain/Trip/DTOs';

/**
 * The address a member's trip calendar is read at, under the API's public address (`api`: the public URL and the prefix the routes
 * are mounted at, ADR 227). A calendar application is handed the address, not a page: it must read it as it is.
 */
export const tripCalendarUrl = (api: string, secret: string) => `${api}/trip-calendars/${secret}.ics`;

/** The address an agenda's calendar is read at (ADR 193), under the API's public address (ADR 227). */
export const agendaCalendarUrl = (api: string, secret: string) => `${api}/agenda-calendars/${secret}.ics`;

type Id = { Params: { id: string } };
type StageId = { Params: { id: string; stageId: string } };
type EntryId = { Params: { entryId: string } };
type VisitId = { Params: { id: string; visitId: string } };
type SuggestionId = { Params: { id: string; suggestionId: string } };
type ProposalId = { Params: { id: string; stageId: string; proposalId: string } };

/** Trips over HTTP (ADR 179). A command is answered 202 with its operation, as request 1 says; a refusal is named by its rule. */
export class FastifyTripsController {
  #module: Module;
  #api: () => string;

  /** `api` is the API's public address, read when a calendar's address is answered (ADR 227). */
  constructor({ module, api = () => '/v1' }: { module: Module; api?: () => string }) {
    this.#module = module;
    this.#api = api;
  }

  async createTrip(
    req: FastifyRequest<{ Body: { name: string; from?: string; to?: string; stages?: StageInput[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(CreateTripCommandEvent.set(req.body));
  }

  async changeTrip(
    req: FastifyRequest<Id & { Body: { name?: string; from?: string; to?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(ChangeTripCommandEvent.set({ tripId: req.params.id, ...req.body }));
  }

  async deleteTrip(req: FastifyRequest<Id>, reply: FastifyReply) {
    return reply.acceptCommand(DeleteTripCommandEvent.set({ tripId: req.params.id }));
  }

  async addStage(req: FastifyRequest<Id & { Body: StageInput }>, reply: FastifyReply) {
    return reply.acceptCommand(AddStageCommandEvent.set({ tripId: req.params.id, ...req.body }));
  }

  async changeStage(
    req: FastifyRequest<
      StageId & {
        Body: {
          place?: PlaceInput;
          checkIn?: string;
          checkOut?: string;
          bookedElsewhere?: BookedElsewhereInput | null;
          guide?: string | null;
        };
      }
    >,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ChangeStageCommandEvent.set({ tripId: req.params.id, stageId: req.params.stageId, ...req.body }),
    );
  }

  /** The legs of a journey through points in turn, measured or estimated (ADR 229); anyone may ask. */
  async getTravelLegs(req: FastifyRequest<{ Querystring: { points: string; mode?: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetTravelLegsQueryHandler)
      .handle({ points: pointsOf(req.query.points), mode: req.query.mode }, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ error: result.error.type, message: result.error.message });
    return { legs: result.data };
  }

  /** Moves a stage and what follows it, in one operation (ADR 228). */
  async rescheduleStage(
    req: FastifyRequest<StageId & { Body: Omit<RescheduleStagePayload, 'tripId' | 'stageId'> }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      RescheduleStageCommandEvent.set({ ...req.body, tripId: req.params.id, stageId: req.params.stageId }),
    );
  }

  /** What moving a stage would do, or the rule that would refuse it; nothing is changed (ADR 228). */
  async previewStageMove(
    req: FastifyRequest<StageId & { Querystring: Omit<RescheduleStagePayload, 'tripId' | 'stageId'> }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(PreviewStageMoveQueryHandler)
      .handle({ ...req.query, id: req.params.id, stageId: req.params.stageId }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async removeStage(req: FastifyRequest<StageId>, reply: FastifyReply) {
    return reply.acceptCommand(RemoveStageCommandEvent.set({ tripId: req.params.id, stageId: req.params.stageId }));
  }

  async attachBooking(req: FastifyRequest<StageId & { Body: { bookingId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      AttachBookingCommandEvent.set({
        tripId: req.params.id,
        stageId: req.params.stageId,
        bookingId: req.body.bookingId,
      }),
    );
  }

  async detachBooking(req: FastifyRequest<StageId>, reply: FastifyReply) {
    return reply.acceptCommand(DetachBookingCommandEvent.set({ tripId: req.params.id, stageId: req.params.stageId }));
  }

  async addVisits(req: FastifyRequest<Id & { Body: { visits: VisitInput[] } }>, reply: FastifyReply) {
    return reply.acceptCommand(AddVisitsCommandEvent.set({ tripId: req.params.id, visits: req.body.visits }));
  }

  async changeVisit(req: FastifyRequest<VisitId & { Body: Partial<VisitInput> }>, reply: FastifyReply) {
    return reply.acceptCommand(
      ChangeVisitCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId, changes: req.body ?? {} }),
    );
  }

  async remindVisit(req: FastifyRequest<VisitId & { Body: { minutes: number | null } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      RemindVisitCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId, minutes: req.body.minutes }),
    );
  }

  async markVisitDone(req: FastifyRequest<VisitId & { Body: { done: boolean } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      MarkVisitDoneCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId, done: req.body.done }),
    );
  }

  /** A visit's guide, all of it (ADR 238). */
  async getVisitGuide(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetVisitGuideQueryHandler)
      .handle({ tripId: req.params.id, visitId: req.params.visitId }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async saveVisitGuide(
    req: FastifyRequest<VisitId & { Body: { guide: VisitGuideInput; expectedVersion?: number | null } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SaveVisitGuideCommandEvent.set({
        tripId: req.params.id,
        visitId: req.params.visitId,
        guide: req.body.guide,
        expectedVersion: req.body.expectedVersion ?? null,
      }),
    );
  }

  async removeVisitGuide(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    return reply.acceptCommand(
      RemoveVisitGuideCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId }),
    );
  }

  async startVisitGuide(req: FastifyRequest<VisitId & { Body?: { stepId?: string | null } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      StartVisitGuideCommandEvent.set({
        tripId: req.params.id,
        visitId: req.params.visitId,
        stepId: req.body?.stepId ?? null,
      }),
    );
  }

  async completeVisitGuideStep(req: FastifyRequest<VisitId & { Body: { stepId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      CompleteVisitGuideStepCommandEvent.set({
        tripId: req.params.id,
        visitId: req.params.visitId,
        stepId: req.body.stepId,
      }),
    );
  }

  async resetVisitGuideProgress(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    return reply.acceptCommand(
      ResetVisitGuideProgressCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId }),
    );
  }

  /** The guides other trips shared of the card a visit was kept from, the best rated first (ADR 242). */
  async getSharedGuides(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetSharedGuidesQueryHandler)
      .handle({ tripId: req.params.id, visitId: req.params.visitId }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async shareVisitGuide(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    return reply.acceptCommand(ShareVisitGuideCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId }));
  }

  async unshareVisitGuide(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    return reply.acceptCommand(
      UnshareVisitGuideCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId }),
    );
  }

  async takeSharedGuide(req: FastifyRequest<VisitId & { Body: { guideId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      TakeSharedGuideCommandEvent.set({
        tripId: req.params.id,
        visitId: req.params.visitId,
        guideId: req.body.guideId,
      }),
    );
  }

  async leaveSharedGuide(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    return reply.acceptCommand(
      LeaveSharedGuideCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId }),
    );
  }

  async rateSharedGuide(req: FastifyRequest<VisitId & { Body: { stars: number } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      RateSharedGuideCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId, stars: req.body.stars }),
    );
  }

  async removeVisit(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    return reply.acceptCommand(RemoveVisitCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId }));
  }

  async suggestVisits(req: FastifyRequest<Id & { Body: { suggestions: SuggestionInput[] } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      SuggestVisitsCommandEvent.set({ tripId: req.params.id, suggestions: req.body.suggestions }),
    );
  }

  async keepSuggestion(
    req: FastifyRequest<SuggestionId & { Body: { day?: string | null } | null }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      KeepSuggestionCommandEvent.set({
        tripId: req.params.id,
        suggestionId: req.params.suggestionId,
        day: req.body?.day ?? null,
      }),
    );
  }

  async passSuggestion(req: FastifyRequest<SuggestionId>, reply: FastifyReply) {
    return reply.acceptCommand(
      PassSuggestionCommandEvent.set({ tripId: req.params.id, suggestionId: req.params.suggestionId }),
    );
  }

  async passProposal(req: FastifyRequest<ProposalId>, reply: FastifyReply) {
    const { id, stageId, proposalId } = req.params;
    return reply.acceptCommand(PassProposalCommandEvent.set({ tripId: id, stageId, proposalId }));
  }

  /** A member invites a companion by email (ADR 237): answered 202, the operation's result the invitation's id. */
  async inviteCompanion(req: FastifyRequest<Id & { Body: { email: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(InviteCompanionCommandEvent.set({ tripId: req.params.id, email: req.body.email }));
  }

  async passActivity(req: FastifyRequest<{ Params: { activityId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(PassActivityCommandEvent.set({ activityId: req.params.activityId }));
  }

  /** Joining answers at once with the trip's id, so that the page opens the trip. */
  async joinTrip(req: FastifyRequest<{ Params: { invitation: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(JoinTripCommandEvent.set({ invitation: req.params.invitation }), {
      present: result => ({ id: (result as { id: string }).id }),
    });
  }

  async leaveTrip(req: FastifyRequest<Id>, reply: FastifyReply) {
    return reply.acceptCommand(LeaveTripCommandEvent.set({ tripId: req.params.id }));
  }

  async removeMember(req: FastifyRequest<{ Params: { id: string; accountId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      RemoveTripMemberCommandEvent.set({ tripId: req.params.id, accountId: req.params.accountId }),
    );
  }

  /** Answered at once with the new invitation; the old one answers no more. */
  async renewInvitation(req: FastifyRequest<Id>, reply: FastifyReply) {
    return reply.awaitCommand(RenewInvitationCommandEvent.set({ tripId: req.params.id }), {
      present: result => ({ invitation: (result as { invitation: string }).invitation }),
    });
  }

  /** Where the caller sets out from and goes after the trip, each their own; the outcome is read later. */
  async setJourneyEnds(req: FastifyRequest<Id & { Body: JourneyEndsInput }>, reply: FastifyReply) {
    return reply.acceptCommand(SetJourneyEndsCommandEvent.set({ tripId: req.params.id, ...req.body }));
  }

  /** Answered at once with the caller's new calendar address; the old one reads nothing from then on. */
  async renewCalendarLink(req: FastifyRequest<Id>, reply: FastifyReply) {
    return reply.awaitCommand(RenewTripCalendarLinkCommandEvent.set({ tripId: req.params.id }), {
      present: result => ({ url: tripCalendarUrl(this.#api(), (result as { secret: string }).secret) }),
    });
  }

  async listMyTrips(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetMyTripsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async getTrip(req: FastifyRequest<Id>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetTripQueryHandler).handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  /** A trip now, as a member asks what to do: the day, the weather where the trip is, what is left to settle (ADR 188). */
  async getTripNow(req: FastifyRequest<Id & { Querystring: { asOf?: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetTripNowQueryHandler)
      .handle({ id: req.params.id, asOf: req.query.asOf }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  /** The events proposed around a stage, for its members to keep as visits or pass (ADR 189). */
  async getStageEvents(
    req: FastifyRequest<{
      Params: { id: string; stageId: string };
      Querystring: { lang?: string; again?: string; wider?: string };
    }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const { lang, again, wider } = req.query;
    const result = await this.#module
      .getQuery(GetStageEventsQueryHandler)
      .handle(
        { id: req.params.id, stageId: req.params.stageId, lang, again: again === 'true', wider: wider === 'true' },
        req.executionContext,
      );
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async getStageSights(
    req: FastifyRequest<{
      Params: { id: string; stageId: string };
      Querystring: { lang?: string; again?: string; wider?: string };
    }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const { lang, again, wider } = req.query;
    const result = await this.#module
      .getQuery(GetStageSightsQueryHandler)
      .handle(
        { id: req.params.id, stageId: req.params.stageId, lang, again: again === 'true', wider: wider === 'true' },
        req.executionContext,
      );
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async getCalendarLink(req: FastifyRequest<Id>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetTripCalendarLinkQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return { url: tripCalendarUrl(this.#api(), result.data.secret) };
  }

  /** What an invitation is to, before one joins; no sign-in is asked. */
  async getInvitation(req: FastifyRequest<{ Params: { invitation: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetTripInvitationQueryHandler)
      .handle({ invitation: req.params.invitation }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** The caller's review of their trip, replacing theirs (the storm trip-review); the outcome is read later. */
  async reviewTrip(
    req: FastifyRequest<Id & { Body: { rating: number; comment?: string | null } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ReviewTripCommandEvent.set({ tripId: req.params.id, rating: req.body.rating, comment: req.body.comment ?? null }),
    );
  }

  /** Shares the trip by a public link; the operation's result carries its key (the storm trip-review). */
  async shareTrip(req: FastifyRequest<Id>, reply: FastifyReply) {
    return reply.acceptCommand(ShareTripCommandEvent.set({ tripId: req.params.id }));
  }

  /** Stops sharing the trip: its public link answers 404 from then on. */
  async unshareTrip(req: FastifyRequest<Id>, reply: FastifyReply) {
    return reply.acceptCommand(UnshareTripCommandEvent.set({ tripId: req.params.id }));
  }

  /** A trip as its public link shows it; no sign-in is asked, and a key no trip is shared by is a 404. */
  async getSharedTrip(req: FastifyRequest<{ Params: { key: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetSharedTripQueryHandler)
      .handle({ key: req.params.key }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** A member's calendar file, as text; an address that is no member's is a 404. No sign-in is asked. */
  async exportCalendar(req: FastifyRequest<{ Params: { secret: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(ExportTripCalendarQueryHandler)
      .handle({ secret: req.params.secret }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return reply.header('content-type', 'text/calendar; charset=utf-8').send(result.data);
  }

  /** Keeps something to do in the caller's own agenda (ADR 193); the owner is the caller, never a field of the body. */
  async addAgendaEntry(req: FastifyRequest<{ Body: AgendaEntryInput }>, reply: FastifyReply) {
    return reply.acceptCommand(AddAgendaEntryCommandEvent.set({ entry: req.body }));
  }

  async changeAgendaEntry(
    req: FastifyRequest<{ Params: { entryId: string }; Body: Partial<VisitInput> }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ChangeAgendaEntryCommandEvent.set({ entryId: req.params.entryId, changes: req.body ?? {} }),
    );
  }

  async removeAgendaEntry(req: FastifyRequest<{ Params: { entryId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RemoveAgendaEntryCommandEvent.set({ entryId: req.params.entryId }));
  }

  /** The guide of an entry of the caller's agenda (ADR 243). */
  async getEntryGuide(req: FastifyRequest<EntryId>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetEntryGuideQueryHandler)
      .handle({ entryId: req.params.entryId }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async saveEntryGuide(
    req: FastifyRequest<EntryId & { Body: { guide: VisitGuideInput; expectedVersion?: number | null } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SaveEntryGuideCommandEvent.set({
        entryId: req.params.entryId,
        guide: req.body.guide,
        expectedVersion: req.body.expectedVersion ?? null,
      }),
    );
  }

  async removeEntryGuide(req: FastifyRequest<EntryId>, reply: FastifyReply) {
    return reply.acceptCommand(RemoveEntryGuideCommandEvent.set({ entryId: req.params.entryId }));
  }

  async startEntryGuide(req: FastifyRequest<EntryId & { Body?: { stepId?: string | null } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      StartEntryGuideCommandEvent.set({ entryId: req.params.entryId, stepId: req.body?.stepId ?? null }),
    );
  }

  async completeEntryGuideStep(req: FastifyRequest<EntryId & { Body: { stepId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      CompleteEntryGuideStepCommandEvent.set({ entryId: req.params.entryId, stepId: req.body.stepId }),
    );
  }

  async resetEntryGuideProgress(req: FastifyRequest<EntryId>, reply: FastifyReply) {
    return reply.acceptCommand(ResetEntryGuideProgressCommandEvent.set({ entryId: req.params.entryId }));
  }

  async attachAgendaEntry(
    req: FastifyRequest<{ Params: { entryId: string }; Body: { tripId: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      AttachAgendaEntryCommandEvent.set({ entryId: req.params.entryId, tripId: req.body.tripId }),
    );
  }

  async detachVisit(req: FastifyRequest<VisitId>, reply: FastifyReply) {
    return reply.acceptCommand(DetachVisitCommandEvent.set({ tripId: req.params.id, visitId: req.params.visitId }));
  }

  async getMyAgenda(req: FastifyRequest<{ Querystring: { from?: string; to?: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetMyAgendaQueryHandler)
      .handle({ from: req.query.from, to: req.query.to }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  /** Things to do around a point, without a trip (ADR 193). */
  async searchActivities(
    req: FastifyRequest<{
      Querystring: {
        lat: string;
        lng: string;
        place?: string;
        from?: string;
        to?: string;
        lang?: string;
        again?: string;
        wider?: string;
      };
    }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const { lat, lng, again, wider, ...rest } = req.query;
    const result = await this.#module
      .getQuery(SearchActivitiesQueryHandler)
      .handle(
        { ...rest, lat: Number(lat), lng: Number(lng), again: again === 'true', wider: wider === 'true' },
        req.executionContext,
      );
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async getAgendaCalendarLink(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetAgendaCalendarLinkQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return { url: result.data.secret ? agendaCalendarUrl(this.#api(), result.data.secret) : null };
  }

  /** Answered at once with the caller's new agenda calendar address; the old one reads nothing from then on. */
  async renewAgendaCalendarLink(_req: FastifyRequest, reply: FastifyReply) {
    return reply.awaitCommand(RenewAgendaCalendarLinkCommandEvent.set({}), {
      present: result => ({ url: agendaCalendarUrl(this.#api(), (result as { secret: string }).secret) }),
    });
  }

  /** A person's agenda calendar file, as text; an address that is no agenda's is a 404. No sign-in is asked. */
  async exportAgendaCalendar(req: FastifyRequest<{ Params: { secret: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(ExportAgendaCalendarQueryHandler)
      .handle({ secret: req.params.secret }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return reply.header('content-type', 'text/calendar; charset=utf-8').send(result.data);
  }

  /** The places a walk tells around the walker (ADR 245); an account the walk mode is not open to is refused 403. */
  async getWalkPlaces(
    req: FastifyRequest<{ Querystring: { lat: string; lng: string; lang?: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const { lat, lng, lang } = req.query;
    const result = await this.#module
      .getQuery(GetWalkPlacesQueryHandler)
      .handle({ lat: Number(lat), lng: Number(lng), lang }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  #refuse(reply: FastifyReply, type: string, message: string) {
    const status =
      type === 'NotATripMember' || type === 'AsOfForTestersOnly' || type === 'WalkModeNotOpen'
        ? 403
        : type === 'NotFound'
          ? 404
          : type === 'NotAllowed'
            ? 401
            : 400;
    return reply.code(status).send({ error: type, message });
  }
}

/** The points of a journey as the address gives them: `lat,lng` separated by `;`, a point that is not one as null. */
export function pointsOf(text: string): ({ lat: number; lng: number } | null)[] {
  return String(text ?? '')
    .split(';')
    .map(each => {
      const [lat, lng] = each.split(',').map(part => (part.trim() === '' ? NaN : Number(part)));
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    });
}
