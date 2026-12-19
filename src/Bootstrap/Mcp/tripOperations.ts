import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, ExecutionContext } from '@Architecture/Application';

import { AddStageCommandEvent } from '@Contexts/Trips/Application/Commands/AddStage/AddStageCommandEvent';
import { AddVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/AddVisits/AddVisitsCommandEvent';
import { AttachBookingCommandEvent } from '@Contexts/Trips/Application/Commands/AttachBooking/AttachBookingCommandEvent';
import { ChangeStageCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeStage/ChangeStageCommandEvent';
import { ChangeTripCommandEvent } from '@Contexts/Trips/Application/Commands/ChangeTrip/ChangeTripCommandEvent';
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
import { PassSuggestionCommandEvent } from '@Contexts/Trips/Application/Commands/PassSuggestion/PassSuggestionCommandEvent';
import { RenewInvitationCommandEvent } from '@Contexts/Trips/Application/Commands/RenewInvitation/RenewInvitationCommandEvent';
import { RenewTripCalendarLinkCommandEvent } from '@Contexts/Trips/Application/Commands/RenewTripCalendarLink/RenewTripCalendarLinkCommandEvent';
import { GetMyTripsQueryHandler } from '@Contexts/Trips/Application/Queries/GetMyTrips/GetMyTripsQueryHandler';
import { GetStageSightsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageSights/GetStageSightsQueryHandler';
import { GetStageEventsQueryHandler } from '@Contexts/Trips/Application/Queries/GetStageEvents/GetStageEventsQueryHandler';
import { GetTripNowQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripNow/GetTripNowQueryHandler';
import { GetTripCalendarLinkQueryHandler } from '@Contexts/Trips/Application/Queries/GetTripCalendarLink/GetTripCalendarLinkQueryHandler';
import { GetTripQueryHandler } from '@Contexts/Trips/Application/Queries/GetTrip/GetTripQueryHandler';
import { tripCalendarUrl } from '@Contexts/Trips/Presentation/API/REST/Controllers/FastifyTripsController';
import {
  AddStageBodySchema,
  AddVisitsBodySchema,
  AttachBookingBodySchema,
  CalendarLinkResSchema,
  ChangeStageBodySchema,
  ChangeTripBodySchema,
  ChangeVisitBodySchema,
  CreateTripBodySchema,
  GetTripNowResSchema,
  GetTripResSchema,
  ListTripsResSchema,
  StageEventsResSchema,
  StageSightsResSchema,
  SuggestVisitsBodySchema,
} from '@Contexts/Trips/Presentation/API/REST/Routes/trips.routes.schema';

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
  onTrip('RemoveVisit', underPath(['tripId', 'visitId'], { type: 'object', properties: {} }), input =>
    RemoveVisitCommandEvent.set({ tripId: tripId(input), visitId: String(input.visitId) }),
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
  onTrip('RenewInvitation', TRIP_ID, input => RenewInvitationCommandEvent.set({ tripId: tripId(input) })),
  {
    name: 'GetTripNow',
    kind: 'query',
    context: 'Trips',
    anonymous: false,
    idempotent: true,
    input: TRIP_ID,
    output: answer(GetTripNowResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Trips')
        .getQuery(GetTripNowQueryHandler)
        .handle({ id: tripId(input) }, context);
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
    async run(input, context, application): Promise<IResult<unknown>> {
      const result = await application
        .getModule('Trips')
        .getQuery(GetTripCalendarLinkQueryHandler)
        .handle({ id: tripId(input) }, context);
      return result.isFailure() ? result : Result.ok({ url: tripCalendarUrl(result.data.secret) });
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
    async run(input, context) {
      const outcome = await outcomeOf(RenewTripCalendarLinkCommandEvent.set({ tripId: tripId(input) }), context);
      return outcome.isFailure()
        ? outcome
        : Result.ok({ url: tripCalendarUrl((outcome.data as { secret: string }).secret) });
    },
  },
];
