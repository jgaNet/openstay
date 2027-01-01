import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, ExecutionContext } from '@Architecture/Application';

import { AddStageCommandEvent } from '@Contexts/Trips/Application/Commands/AddStage/AddStageCommandEvent';
import { AddVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/AddVisits/AddVisitsCommandEvent';
import { AttachBookingCommandEvent } from '@Contexts/Trips/Application/Commands/AttachBooking/AttachBookingCommandEvent';
import { ChangeStageCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeStage/ChangeStageCommandEvent';
import { RescheduleStageCommandEvent } from '@Contexts/Trips/Application/Commands/RescheduleStage/RescheduleStageCommandEvent';
import { GetTravelLegsQueryHandler } from '@Contexts/Trips/Application/Queries/GetTravelLegs/GetTravelLegsQueryHandler';
import { PreviewStageMoveQueryHandler } from '@Contexts/Trips/Application/Queries/PreviewStageMove/PreviewStageMoveQueryHandler';
import { ChangeTripCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeTrip/ChangeTripCommandEvent';
import { SaveVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/SaveVisitGuide/SaveVisitGuideCommandEvent';
import { RemoveVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveVisitGuide/RemoveVisitGuideCommandEvent';
import { StartVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/StartVisitGuide/StartVisitGuideCommandEvent';
import { ShareVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/ShareVisitGuide/ShareVisitGuideCommandEvent';
import { UnshareVisitGuideCommandEvent } from '@Contexts/Trips/Application/Commands/UnshareVisitGuide/UnshareVisitGuideCommandEvent';
import { TakeSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/TakeSharedGuide/TakeSharedGuideCommandEvent';
import { LeaveSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/LeaveSharedGuide/LeaveSharedGuideCommandEvent';
import { RateSharedGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RateSharedGuide/RateSharedGuideCommandEvent';
import { GetSharedGuidesQueryHandler } from '@Contexts/Trips/Application/Queries/GetSharedGuides/GetSharedGuidesQueryHandler';
import { CompleteVisitGuideStepCommandEvent } from '@Contexts/Trips/Application/Commands/CompleteVisitGuideStep/CompleteVisitGuideStepCommandEvent';
import { ResetVisitGuideProgressCommandEvent } from '@Contexts/Trips/Application/Commands/ResetVisitGuideProgress/ResetVisitGuideProgressCommandEvent';
import { GetVisitGuideQueryHandler } from '@Contexts/Trips/Application/Queries/GetVisitGuide/GetVisitGuideQueryHandler';
import { SaveEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/SaveEntryGuide/SaveEntryGuideCommandEvent';
import { RemoveEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveEntryGuide/RemoveEntryGuideCommandEvent';
import { StartEntryGuideCommandEvent } from '@Contexts/Trips/Application/Commands/StartEntryGuide/StartEntryGuideCommandEvent';
import { CompleteEntryGuideStepCommandEvent } from '@Contexts/Trips/Application/Commands/CompleteEntryGuideStep/CompleteEntryGuideStepCommandEvent';
import { ResetEntryGuideProgressCommandEvent } from '@Contexts/Trips/Application/Commands/ResetEntryGuideProgress/ResetEntryGuideProgressCommandEvent';
import { GetEntryGuideQueryHandler } from '@Contexts/Trips/Application/Queries/GetEntryGuide/GetEntryGuideQueryHandler';
import { ChangeVisitCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeVisit/ChangeVisitCommandEvent';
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
import { PassProposalCommandEvent } from '@Contexts/Trips/Application/Commands/PassProposal/PassProposalCommandEvent';
import { PassActivityCommandEvent } from '@Contexts/Trips/Application/Commands/PassActivity/PassActivityCommandEvent';
import { PassSuggestionCommandEvent } from '@Contexts/Trips/Application/Commands/PassSuggestion/PassSuggestionCommandEvent';
import { InviteCompanionCommandEvent } from '@Contexts/Trips/Application/Commands/InviteCompanion/InviteCompanionCommandEvent';
import { RenewInvitationCommandEvent } from '@Contexts/Trips/Application/Commands/RenewInvitation/RenewInvitationCommandEvent';
import { RenewTripCalendarLinkCommandEvent } from '@Contexts/Trips/Application/Commands/RenewTripCalendarLink/RenewTripCalendarLinkCommandEvent';
import { RemindVisitCommandEvent } from '@Contexts/Trips/Application/Commands/RemindVisit/RemindVisitCommandEvent';
import { SetJourneyEndsCommandEvent } from '@Contexts/Trips/Application/Commands/SetJourneyEnds/SetJourneyEndsCommandEvent';
import { AddAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/AddAgendaEntry/AddAgendaEntryCommandEvent';
import { AttachAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/AttachAgendaEntry/AttachAgendaEntryCommandEvent';
import { ChangeAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeAgendaEntry/ChangeAgendaEntryCommandEvent';
import { DetachVisitCommandEvent } from '@Contexts/Trips/Application/Commands/DetachVisit/DetachVisitCommandEvent';
import { RemoveAgendaEntryCommandEvent } from '@Contexts/Trips/Application/Commands/RemoveAgendaEntry/RemoveAgendaEntryCommandEvent';
import { RenewAgendaCalendarLinkCommandEvent } from '@Contexts/Trips/Application/Commands/RenewAgendaCalendarLink/RenewAgendaCalendarLinkCommandEvent';
import { GetAgendaCalendarLinkQueryHandler } from '@Contexts/Trips/Application/Queries/GetAgendaCalendarLink/GetAgendaCalendarLinkQueryHandler';
import { GetMyAgendaQueryHandler } from '@Contexts/Trips/Application/Queries/GetMyAgenda/GetMyAgendaQueryHandler';
import { SearchActivitiesQueryHandler } from '@Contexts/Trips/Application/Queries/SearchActivities/SearchActivitiesQueryHandler';
import { GetMyTripsQueryHandler } from '@Contexts/Trips/Application/Queries/GetMyTrips/GetMyTripsQueryHandler';
import { GetStageSightsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageSights/GetStageSightsQueryHandler';
import { GetStageEventsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageEvents/GetStageEventsQueryHandler';
import { GetTripNowQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripNow/GetTripNowQueryHandler';
import { GetTripCalendarLinkQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripCalendarLink/GetTripCalendarLinkQueryHandler';
import { GetTripQueryHandler } from '@Contexts/Trips/Application/Queries/GetTrip/GetTripQueryHandler';
import {
  agendaCalendarUrl,
  tripCalendarUrl,
} from '@Contexts/Trips/Presentation/API/REST/Controllers/FastifyTripsController';
import {
  InviteCompanionBodySchema,
  AddAgendaEntryBodySchema,
  AgendaCalendarLinkResSchema,
  GetAgendaResSchema,
  SearchActivitiesResSchema,
  AddStageBodySchema,
  AddVisitsBodySchema,
  AttachBookingBodySchema,
  CalendarLinkResSchema,
  ChangeStageBodySchema,
  RemindVisitBodySchema,
  SetJourneyEndsBodySchema,
  PreviewStageMoveQuerySchema,
  PreviewStageMoveResSchema,
  RescheduleStageBodySchema,
  TravelLegsResSchema,
  ChangeTripBodySchema,
  ChangeVisitBodySchema,
  GetVisitGuideResSchema,
  SaveVisitGuideBodySchema,
  CreateTripBodySchema,
  GetTripNowResSchema,
  GetTripResSchema,
  ListTripsResSchema,
  StageEventsResSchema,
  StageSightsResSchema,
  SuggestVisitsBodySchema,
  GetSharedGuidesResSchema,
  RateSharedGuideBodySchema,
  TakeSharedGuideBodySchema,
} from '@Contexts/Trips/Presentation/API/REST/Routes/trips.routes.schema';

import { MAP_TILES, ROUTE_TO } from './apps';
import { answer, listed, outcomeOf, underPath, type Answers, type JsonSchema, type Operation } from './table';

type Input = Record<string, unknown>;
type Build = (input: Input) => CommandEvent<unknown>;

const TRIP = answer(GetTripResSchema as unknown as Answers);
const CALENDAR = answer(CalendarLinkResSchema as unknown as Answers);
const DONE: JsonSchema = { type: 'object', required: ['id'], properties: { id: { type: 'string' } } };
const schema = (s: unknown) => s as JsonSchema;

const readTrip = (application: Application, context: ExecutionContext, id: string) =>
  application.getModule('Trips').getQuery(GetTripQueryHandler).handle({ id }, context);

/** A command on a trip, then the trip as it now is: what the assistant shows the person next (ADR 119). */
function onTrip(name: string, input: JsonSchema, build: Build): Operation {
  return {
    name,
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input,
    output: TRIP,
    command: build,
    async run(given, context, application) {
      const outcome = await outcomeOf(build(given), context);
      if (outcome.isFailure()) return outcome;
      return readTrip(application, context, String(given.tripId));
    },
  };
}

/** A command whose answer is its own result: leaving, deleting. */
function settling(name: string, input: JsonSchema, build: Build): Operation {
  return {
    name,
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input,
    output: DONE,
    command: build,
    async run(given, context) {
      const outcome = await outcomeOf(build(given), context);
      return outcome.isFailure() ? outcome : Result.ok({ id: String(given.tripId) });
    },
  };
}

const VISIT_ID = {
  type: 'object',
  required: ['tripId', 'visitId'],
  properties: { tripId: { type: 'string' }, visitId: { type: 'string' } },
} as JsonSchema;
// The guide, and for its view the tiles its steps' maps are drawn from (ADR 187) and the address a route to a step is asked at: the
// view holds no address of its own.
const GUIDE_ANSWER = answer(GetVisitGuideResSchema as unknown as Answers);
const GUIDE: JsonSchema = {
  ...GUIDE_ANSWER,
  properties: {
    ...(GUIDE_ANSWER.properties as Record<string, unknown>),
    map: {
      type: 'object',
      required: ['url', 'attribution'],
      properties: { url: { type: 'string' }, attribution: { type: 'string' } },
      description: 'The tiles each step’s map is drawn from',
    },
    route: {
      type: 'object',
      required: ['url', 'onFoot'],
      properties: { url: { type: 'string' }, onFoot: { type: 'string' } },
      description:
        'Where the view asks the route to a step from where the person is ({to}: the step’s point), and what it adds when it is walked',
    },
  },
};
const saveGuide: Build = input =>
  SaveVisitGuideCommandEvent.set({
    tripId: String(input.tripId),
    visitId: String(input.visitId),
    guide: input.guide as never,
    expectedVersion: typeof input.expectedVersion === 'number' ? input.expectedVersion : null,
  });
const removeGuide: Build = input =>
  RemoveVisitGuideCommandEvent.set({ tripId: String(input.tripId), visitId: String(input.visitId) });
const leaveGuide: Build = input =>
  LeaveSharedGuideCommandEvent.set({ tripId: String(input.tripId), visitId: String(input.visitId) });
const readGuide = async (application: Application, context: ExecutionContext, input: Input) => {
  const read = await application
    .getModule('Trips')
    .getQuery(GetVisitGuideQueryHandler)
    .handle({ tripId: String(input.tripId), visitId: String(input.visitId) }, context);
  return read.isFailure() ? read : Result.ok({ ...read.data, map: MAP_TILES, route: ROUTE_TO });
};

const ENTRY_ID = { type: 'object', required: ['entryId'], properties: { entryId: { type: 'string' } } } as JsonSchema;
const readEntryGuide = async (application: Application, context: ExecutionContext, input: Input) => {
  const read = await application
    .getModule('Trips')
    .getQuery(GetEntryGuideQueryHandler)
    .handle({ entryId: String(input.entryId) }, context);
  return read.isFailure() ? read : Result.ok({ ...read.data, map: MAP_TILES, route: ROUTE_TO });
};

const TRIP_ID = { type: 'object', required: ['tripId'], properties: { tripId: { type: 'string' } } } as JsonSchema;
const tripId = (input: Input) => String(input.tripId);

/**
 * Trips over MCP (ADR 179): a trip kept and shared with the group, its stages, the places to visit, the bookings attached to its
 * stages and each member's calendar link. A command answers the trip as it now is, so that the assistant shows it next.
 */
export const tripOperations: Operation[] = [
  {
    name: 'CreateTrip',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input: schema(CreateTripBodySchema),
    output: TRIP,
    command: input => CreateTripCommandEvent.set(input as never),
    async run(input, context, application) {
      const outcome = await outcomeOf(CreateTripCommandEvent.set(input as never), context);
      if (outcome.isFailure()) return outcome;
      return readTrip(application, context, (outcome.data as { id: string }).id);
    },
  },
  {
    name: 'GetMyTrips',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListTripsResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application.getModule('Trips').getQuery(GetMyTripsQueryHandler).handle({}, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetTrip',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: TRIP_ID,
    output: TRIP,
    async run(input, context, application) {
      return readTrip(application, context, tripId(input));
    },
  },
  onTrip('ChangeTrip', underPath(['tripId'], schema(ChangeTripBodySchema)), input =>
    ChangeTripCommandEvent.set(input as never),
  ),
  settling('DeleteTrip', TRIP_ID, input => DeleteTripCommandEvent.set({ tripId: tripId(input) })),
  onTrip('AddStage', underPath(['tripId'], schema(AddStageBodySchema)), input =>
    AddStageCommandEvent.set(input as never),
  ),
  onTrip('ChangeStage', underPath(['tripId', 'stageId'], schema(ChangeStageBodySchema)), input =>
    ChangeStageCommandEvent.set(input as never),
  ),
  onTrip('SetJourneyEnds', underPath(['tripId'], schema(SetJourneyEndsBodySchema)), input =>
    SetJourneyEndsCommandEvent.set(input as never),
  ),
  // A stage moved in one call, the rest following as asked (ADR 228); the dates are those it is to have, so asked again it moves nothing.
  {
    ...onTrip('RescheduleStage', underPath(['tripId', 'stageId'], schema(RescheduleStageBodySchema)), input =>
      RescheduleStageCommandEvent.set(input as never),
    ),
    idempotent: true,
  },
  // The legs between stages, measured or estimated and said so (ADR 229); anyone may ask, it reads no one's trip.
  {
    name: 'GetTravelLegs',
    kind: 'query',
    context: 'Trips',
    anonymous: true,
    idempotent: true,
    input: {
      type: 'object',
      required: ['points'],
      properties: {
        points: {
          type: 'array',
          minItems: 2,
          maxItems: 10,
          items: {
            type: ['object', 'null'],
            required: ['lat', 'lng'],
            properties: { lat: { type: 'number' }, lng: { type: 'number' } },
          },
        },
        mode: { type: 'string', description: 'driving (the default), cycling, walking or transit' },
      },
    },
    output: answer(TravelLegsResSchema as unknown as Answers),
    async run(input, context, application): Promise<IResult<unknown>> {
      const result = await application
        .getModule('Trips')
        .getQuery(GetTravelLegsQueryHandler)
        .handle(
          {
            points: (Array.isArray(input.points) ? input.points : []) as never,
            mode: input.mode === undefined ? undefined : String(input.mode),
          },
          context,
        );
      return result.isFailure() ? result : Result.ok({ legs: result.data });
    },
  },
  {
    name: 'PreviewStageMove',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: underPath(['tripId', 'stageId'], schema(PreviewStageMoveQuerySchema)),
    output: answer(PreviewStageMoveResSchema as unknown as Answers),
    async run(input, context, application): Promise<IResult<unknown>> {
      const { tripId: id, stageId, ...move } = input as Record<string, never>;
      return application
        .getModule('Trips')
        .getQuery(PreviewStageMoveQueryHandler)
        .handle({ ...(move as object), id: String(id), stageId: String(stageId) } as never, context);
    },
  },
  onTrip('RemoveStage', underPath(['tripId', 'stageId'], { type: 'object', properties: {} }), input =>
    RemoveStageCommandEvent.set({ tripId: tripId(input), stageId: String(input.stageId) }),
  ),
  onTrip('AttachBooking', underPath(['tripId', 'stageId'], schema(AttachBookingBodySchema)), input =>
    AttachBookingCommandEvent.set({
      tripId: tripId(input),
      stageId: String(input.stageId),
      bookingId: String(input.bookingId),
    }),
  ),
  onTrip('DetachBooking', underPath(['tripId', 'stageId'], { type: 'object', properties: {} }), input =>
    DetachBookingCommandEvent.set({ tripId: tripId(input), stageId: String(input.stageId) }),
  ),
  onTrip('AddVisits', underPath(['tripId'], schema(AddVisitsBodySchema)), input =>
    AddVisitsCommandEvent.set({ tripId: tripId(input), visits: input.visits as never }),
  ),
  onTrip('ChangeVisit', underPath(['tripId', 'visitId'], schema(ChangeVisitBodySchema)), input => {
    const changes = { ...input };
    delete changes.tripId;
    delete changes.visitId;
    return ChangeVisitCommandEvent.set({
      tripId: tripId(input),
      visitId: String(input.visitId),
      changes: changes as never,
    });
  }),
  // A visit's guide (ADR 238): written all at once, read all at once, its text never in the trip.
  {
    name: 'SaveVisitGuide',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: underPath(['tripId', 'visitId'], schema(SaveVisitGuideBodySchema)),
    output: GUIDE,
    command: saveGuide,
    async run(input, context, application) {
      const outcome = await outcomeOf(saveGuide(input), context);
      if (outcome.isFailure()) return outcome;
      return readGuide(application, context, input);
    },
  },
  {
    name: 'GetVisitGuide',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: VISIT_ID,
    output: GUIDE,
    async run(input, context, application) {
      return readGuide(application, context, input);
    },
  },
  {
    name: 'RemoveVisitGuide',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input: VISIT_ID,
    output: DONE,
    command: removeGuide,
    async run(input, context) {
      const outcome = await outcomeOf(removeGuide(input), context);
      return outcome.isFailure() ? outcome : Result.ok({ id: String(input.visitId) });
    },
  },
  // A guide shared with the travellers who keep the same card (ADR 242): the guides offered, then taken, left and rated.
  {
    name: 'GetSharedGuides',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: VISIT_ID,
    output: {
      type: 'object',
      required: ['guides'],
      properties: { guides: (GetSharedGuidesResSchema as unknown as Answers)[200] as JsonSchema },
    },
    async run(input, context, application): Promise<IResult<unknown>> {
      const result = await application
        .getModule('Trips')
        .getQuery(GetSharedGuidesQueryHandler)
        .handle({ tripId: String(input.tripId), visitId: String(input.visitId) }, context);
      return result.isFailure() ? result : Result.ok({ guides: result.data });
    },
  },
  {
    name: 'LeaveSharedGuide',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input: VISIT_ID,
    output: DONE,
    command: leaveGuide,
    async run(input, context) {
      const outcome = await outcomeOf(leaveGuide(input), context);
      return outcome.isFailure() ? outcome : Result.ok({ id: String(input.visitId) });
    },
  },
  // A traveller's own place in a guide (ADR 239): each answers the guide with their progress, for the widget to draw it.
  ...(
    [
      [
        'ShareVisitGuide',
        { type: 'object', properties: {} },
        (input: Input) =>
          ShareVisitGuideCommandEvent.set({ tripId: String(input.tripId), visitId: String(input.visitId) }),
        true,
      ],
      [
        'UnshareVisitGuide',
        { type: 'object', properties: {} },
        (input: Input) =>
          UnshareVisitGuideCommandEvent.set({ tripId: String(input.tripId), visitId: String(input.visitId) }),
        true,
      ],
      [
        'TakeSharedGuide',
        schema(TakeSharedGuideBodySchema),
        (input: Input) =>
          TakeSharedGuideCommandEvent.set({
            tripId: String(input.tripId),
            visitId: String(input.visitId),
            guideId: String(input.guideId),
          }),
        true,
      ],
      [
        'RateSharedGuide',
        schema(RateSharedGuideBodySchema),
        (input: Input) =>
          RateSharedGuideCommandEvent.set({
            tripId: String(input.tripId),
            visitId: String(input.visitId),
            stars: Number(input.stars),
          }),
        true,
      ],
      [
        'StartVisitGuide',
        { type: 'object', properties: { stepId: { type: ['string', 'null'] } } },
        (input: Input) =>
          StartVisitGuideCommandEvent.set({
            tripId: String(input.tripId),
            visitId: String(input.visitId),
            stepId: typeof input.stepId === 'string' ? input.stepId : null,
          }),
        true,
      ],
      [
        'CompleteVisitGuideStep',
        { type: 'object', required: ['stepId'], properties: { stepId: { type: 'string' } } },
        (input: Input) =>
          CompleteVisitGuideStepCommandEvent.set({
            tripId: String(input.tripId),
            visitId: String(input.visitId),
            stepId: String(input.stepId),
          }),
        true,
      ],
      [
        'ResetVisitGuideProgress',
        { type: 'object', properties: {} },
        (input: Input) =>
          ResetVisitGuideProgressCommandEvent.set({ tripId: String(input.tripId), visitId: String(input.visitId) }),
        true,
      ],
    ] as [string, JsonSchema, Build, boolean][]
  ).map(([name, body, build, idempotent]): Operation => ({
    name,
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent,
    input: underPath(['tripId', 'visitId'], body),
    output: GUIDE,
    command: build,
    async run(input, context, application) {
      const outcome = await outcomeOf(build(input), context);
      if (outcome.isFailure()) return outcome;
      return readGuide(application, context, input);
    },
  })),
  // The guide of an entry of the person's agenda (ADR 243): theirs alone, written, read and followed as a visit's.
  ...(
    [
      [
        'SaveEntryGuide',
        schema(SaveVisitGuideBodySchema),
        (input: Input) =>
          SaveEntryGuideCommandEvent.set({
            entryId: String(input.entryId),
            guide: input.guide as never,
            expectedVersion: typeof input.expectedVersion === 'number' ? input.expectedVersion : null,
          }),
        true,
      ],
      [
        'StartEntryGuide',
        { type: 'object', properties: { stepId: { type: ['string', 'null'] } } },
        (input: Input) =>
          StartEntryGuideCommandEvent.set({
            entryId: String(input.entryId),
            stepId: typeof input.stepId === 'string' ? input.stepId : null,
          }),
        true,
      ],
      [
        'CompleteEntryGuideStep',
        { type: 'object', required: ['stepId'], properties: { stepId: { type: 'string' } } },
        (input: Input) =>
          CompleteEntryGuideStepCommandEvent.set({ entryId: String(input.entryId), stepId: String(input.stepId) }),
        true,
      ],
      [
        'ResetEntryGuideProgress',
        { type: 'object', properties: {} },
        (input: Input) => ResetEntryGuideProgressCommandEvent.set({ entryId: String(input.entryId) }),
        true,
      ],
    ] as [string, JsonSchema, Build, boolean][]
  ).map(([name, body, build, idempotent]): Operation => ({
    name,
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent,
    input: underPath(['entryId'], body),
    output: GUIDE,
    command: build,
    async run(input, context, application) {
      const outcome = await outcomeOf(build(input), context);
      if (outcome.isFailure()) return outcome;
      return readEntryGuide(application, context, input);
    },
  })),
  {
    name: 'GetEntryGuide',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: ENTRY_ID,
    output: GUIDE,
    async run(input, context, application) {
      return readEntryGuide(application, context, input);
    },
  },
  {
    name: 'RemoveEntryGuide',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input: ENTRY_ID,
    output: DONE,
    command: input => RemoveEntryGuideCommandEvent.set({ entryId: String(input.entryId) }),
    async run(input, context) {
      const outcome = await outcomeOf(RemoveEntryGuideCommandEvent.set({ entryId: String(input.entryId) }), context);
      return outcome.isFailure() ? outcome : Result.ok({ id: String(input.entryId) });
    },
  },
  onTrip('RemoveVisit', underPath(['tripId', 'visitId'], { type: 'object', properties: {} }), input =>
    RemoveVisitCommandEvent.set({ tripId: tripId(input), visitId: String(input.visitId) }),
  ),
  // A member's own reminder before a visit (the storm visit-reminders): an alarm in their calendar of the trip.
  onTrip('RemindVisit', underPath(['tripId', 'visitId'], schema(RemindVisitBodySchema)), input =>
    RemindVisitCommandEvent.set({
      tripId: tripId(input),
      visitId: String(input.visitId),
      minutes: (input.minutes as number | null) ?? null,
    }),
  ),
  onTrip('SuggestVisits', underPath(['tripId'], schema(SuggestVisitsBodySchema)), input =>
    SuggestVisitsCommandEvent.set({ tripId: tripId(input), suggestions: input.suggestions as never }),
  ),
  onTrip(
    'KeepSuggestion',
    underPath(['tripId', 'suggestionId'], {
      type: 'object',
      properties: {
        day: { type: ['string', 'null'], description: 'The day it is kept for (YYYY-MM-DD), else its own' },
      },
    }),
    input =>
      KeepSuggestionCommandEvent.set({
        tripId: tripId(input),
        suggestionId: String(input.suggestionId),
        day: typeof input.day === 'string' ? input.day : null,
      }),
  ),
  onTrip('PassSuggestion', underPath(['tripId', 'suggestionId'], { type: 'object', properties: {} }), input =>
    PassSuggestionCommandEvent.set({ tripId: tripId(input), suggestionId: String(input.suggestionId) }),
  ),
  onTrip('PassProposal', underPath(['tripId', 'stageId', 'proposalId'], { type: 'object', properties: {} }), input =>
    PassProposalCommandEvent.set({
      tripId: tripId(input),
      stageId: String(input.stageId),
      proposalId: String(input.proposalId),
    }),
  ),
  {
    name: 'JoinTrip',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input: {
      type: 'object',
      required: ['invitation'],
      properties: { invitation: { type: 'string', description: 'The part of the invitation link after #' } },
    },
    output: TRIP,
    command: input => JoinTripCommandEvent.set({ invitation: String(input.invitation) }),
    async run(input, context, application) {
      const outcome = await outcomeOf(JoinTripCommandEvent.set({ invitation: String(input.invitation) }), context);
      if (outcome.isFailure()) return outcome;
      return readTrip(application, context, (outcome.data as { id: string }).id);
    },
  },
  settling('LeaveTrip', TRIP_ID, input => LeaveTripCommandEvent.set({ tripId: tripId(input) })),
  onTrip('RemoveTripMember', underPath(['tripId', 'accountId'], { type: 'object', properties: {} }), input =>
    RemoveTripMemberCommandEvent.set({ tripId: tripId(input), accountId: String(input.accountId) }),
  ),
  onTrip('InviteCompanion', underPath(['tripId'], schema(InviteCompanionBodySchema)), input =>
    InviteCompanionCommandEvent.set({ tripId: tripId(input), email: String(input.email) }),
  ),
  onTrip('RenewInvitation', TRIP_ID, input => RenewInvitationCommandEvent.set({ tripId: tripId(input) })),
  {
    name: 'GetTripNow',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: {
      type: 'object',
      required: ['tripId'],
      properties: {
        tripId: { type: 'string' },
        asOf: { type: 'string', description: 'Test accounts only: the day (YYYY-MM-DD) or UTC time to read it on' },
      },
    } as JsonSchema,
    output: answer(GetTripNowResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Trips')
        .getQuery(GetTripNowQueryHandler)
        .handle({ id: tripId(input), asOf: input.asOf === undefined ? undefined : String(input.asOf) }, context);
    },
  },
  {
    name: 'GetStageEvents',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: underPath(['tripId', 'stageId'], {
      type: 'object',
      properties: {
        lang: { type: 'string', enum: ['fr', 'en'], description: 'The language of the events: fr (default) or en' },
      },
    }),
    output: answer(StageEventsResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Trips')
        .getQuery(GetStageEventsQueryHandler)
        .handle(
          {
            id: tripId(input),
            stageId: String(input.stageId),
            lang: typeof input.lang === 'string' ? input.lang : undefined,
          },
          context,
        );
    },
  },
  {
    name: 'GetStageSights',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: underPath(['tripId', 'stageId'], {
      type: 'object',
      properties: {
        lang: { type: 'string', enum: ['fr', 'en'], description: 'The language of the places: fr (default) or en' },
      },
    }),
    output: answer(StageSightsResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Trips')
        .getQuery(GetStageSightsQueryHandler)
        .handle(
          {
            id: tripId(input),
            stageId: String(input.stageId),
            lang: typeof input.lang === 'string' ? input.lang : undefined,
          },
          context,
        );
    },
  },
  {
    name: 'GetTripCalendarLink',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: TRIP_ID,
    output: CALENDAR,
    async run(input, context, application, served): Promise<IResult<unknown>> {
      const result = await application
        .getModule('Trips')
        .getQuery(GetTripCalendarLinkQueryHandler)
        .handle({ id: tripId(input) }, context);
      return result.isFailure() ? result : Result.ok({ url: tripCalendarUrl(served.api, result.data.secret) });
    },
  },
  {
    name: 'RenewTripCalendarLink',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input: TRIP_ID,
    output: CALENDAR,
    command: input => RenewTripCalendarLinkCommandEvent.set({ tripId: tripId(input) }),
    async run(input, context, _application, served) {
      const outcome = await outcomeOf(RenewTripCalendarLinkCommandEvent.set({ tripId: tripId(input) }), context);
      return outcome.isFailure()
        ? outcome
        : Result.ok({ url: tripCalendarUrl(served.api, (outcome.data as { secret: string }).secret) });
    },
  },
];

const AGENDA = answer(GetAgendaResSchema as unknown as Answers);
const optionalText = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** The caller's calendar, from a day to another (ADR 193). */
const readAgenda = (application: Application, context: ExecutionContext, from?: string, to?: string) =>
  application.getModule('Trips').getQuery(GetMyAgendaQueryHandler).handle({ from, to }, context);

/** A command on the caller's agenda, answered `{ id }` once it is done: a success is said only once it is (ADR 193). */
function onAgenda(name: string, input: JsonSchema, build: Build, id: (input: Input) => string | null): Operation {
  return {
    name,
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input,
    output: DONE,
    command: build,
    async run(given, context) {
      const outcome = await outcomeOf(build(given), context);
      if (outcome.isFailure()) return outcome;
      return Result.ok({ id: id(given) ?? (outcome.data as { id: string }).id });
    },
  };
}

/**
 * A traveller's own agenda over MCP (ADR 193): things to do found without a trip, kept, changed and removed in their calendar,
 * attached to a trip and detached back, and its calendar link. The owner is always the person signed in.
 */
export const agendaOperations: Operation[] = [
  {
    name: 'SearchActivities',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: {
      type: 'object',
      required: ['lat', 'lng'],
      properties: {
        lat: { type: 'number', description: "The place's latitude" },
        lng: { type: 'number', description: "The place's longitude" },
        place: { type: 'string', description: 'The name of the place, as the person said it' },
        from: { type: 'string', description: 'The first day, YYYY-MM-DD (today by default)' },
        to: { type: 'string', description: 'The last day, YYYY-MM-DD (the first by default; 31 days at most)' },
        lang: { type: 'string', enum: ['fr', 'en'], description: 'The language of the answers: fr (default) or en' },
      },
    },
    output: answer(SearchActivitiesResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Trips')
        .getQuery(SearchActivitiesQueryHandler)
        .handle(
          {
            lat: input.lat as number,
            lng: input.lng as number,
            place: optionalText(input.place),
            from: optionalText(input.from),
            to: optionalText(input.to),
            lang: optionalText(input.lang),
          },
          context,
        );
    },
  },
  {
    name: 'GetMyAgenda',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'The first day, YYYY-MM-DD (today by default)' },
        to: { type: 'string', description: 'The last day, YYYY-MM-DD (to the end by default)' },
      },
    },
    output: AGENDA,
    async run(input, context, application) {
      return readAgenda(application, context, optionalText(input.from), optionalText(input.to));
    },
  },
  onAgenda(
    'AddAgendaEntry',
    schema(AddAgendaEntryBodySchema),
    input => AddAgendaEntryCommandEvent.set({ entry: input as never }),
    () => null,
  ),
  onAgenda(
    'PassActivity',
    underPath(['activityId'], { type: 'object', properties: {} }),
    input => PassActivityCommandEvent.set({ activityId: String(input.activityId) }),
    input => String(input.activityId),
  ),
  onAgenda(
    'ChangeAgendaEntry',
    underPath(['entryId'], schema(ChangeVisitBodySchema)),
    input => {
      const { entryId, ...changes } = input;
      return ChangeAgendaEntryCommandEvent.set({ entryId: String(entryId), changes: changes as never });
    },
    input => String(input.entryId),
  ),
  onAgenda(
    'RemoveAgendaEntry',
    ENTRY_ID,
    input => RemoveAgendaEntryCommandEvent.set({ entryId: String(input.entryId) }),
    input => String(input.entryId),
  ),
  onTrip('AttachAgendaEntry', underPath(['entryId', 'tripId'], { type: 'object', properties: {} }), input =>
    AttachAgendaEntryCommandEvent.set({ entryId: String(input.entryId), tripId: tripId(input) }),
  ),
  onAgenda(
    'DetachVisit',
    underPath(['tripId', 'visitId'], { type: 'object', properties: {} }),
    input => DetachVisitCommandEvent.set({ tripId: tripId(input), visitId: String(input.visitId) }),
    input => String(input.visitId),
  ),
  {
    name: 'GetAgendaCalendarLink',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(AgendaCalendarLinkResSchema as unknown as Answers),
    async run(_input, context, application, served): Promise<IResult<unknown>> {
      const result = await application
        .getModule('Trips')
        .getQuery(GetAgendaCalendarLinkQueryHandler)
        .handle({}, context);
      return result.isFailure()
        ? result
        : Result.ok({ url: result.data.secret ? agendaCalendarUrl(served.api, result.data.secret) : null });
    },
  },
  {
    name: 'RenewAgendaCalendarLink',
    kind: 'command',
    context: 'Trips',
    anonymous: false,
    idempotent: false,
    input: { type: 'object', properties: {} },
    output: CALENDAR,
    command: () => RenewAgendaCalendarLinkCommandEvent.set({}),
    async run(_input, context, _application, served) {
      const outcome = await outcomeOf(RenewAgendaCalendarLinkCommandEvent.set({}), context);
      return outcome.isFailure()
        ? outcome
        : Result.ok({ url: agendaCalendarUrl(served.api, (outcome.data as { secret: string }).secret) });
    },
  },
];
