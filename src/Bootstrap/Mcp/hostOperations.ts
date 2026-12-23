import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { AcceptBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandEvent';
import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { BlockNightsInListingsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandEvent';
import { DeclineBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandEvent';
import { LinkOutsideCalendarsCommandEvent } from '@Contexts/Booking/Application/Commands/LinkOutsideCalendars/LinkOutsideCalendarsCommandEvent';
import { RotateCalendarLinkCommandEvent } from '@Contexts/Booking/Application/Commands/RotateCalendarLink/RotateCalendarLinkCommandEvent';
import { SetNightRestrictionsCommandEvent } from '@Contexts/Booking/Application/Commands/SetNightRestrictions/SetNightRestrictionsCommandEvent';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetBookingConditionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingConditions/GetBookingConditionsQueryHandler';
import { GetBookingHistoryQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingHistory/GetBookingHistoryQueryHandler';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetCalendarConflictsQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendarConflicts/GetCalendarConflictsQueryHandler';
import { calendarUrl } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyCalendarLinkController';
import { GetCalendarLinkQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendarLink/GetCalendarLinkQueryHandler';
import { GetHostBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostBookings/GetHostBookingsQueryHandler';
import { GetHostOccupancyQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostOccupancy/GetHostOccupancyQueryHandler';
import { GetImportedCalendarsQueryHandler } from '@Contexts/Booking/Application/Queries/GetImportedCalendars/GetImportedCalendarsQueryHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetNightsBookedQueryHandler } from '@Contexts/Booking/Application/Queries/GetNightsBooked/GetNightsBookedQueryHandler';
import {
  GetBookingConditionsResSchema,
  GetBookingHistoryResSchema,
  GetBookingResSchema,
  ListBookingsResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes.schema';
import {
  GetCalendarResSchema,
  GetNightsBookedResSchema,
  NightRangeBodySchema,
  NightRestrictionsBodySchema,
  NightsBookedQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes.schema';
import {
  GetCalendarLinkResSchema,
  RotateCalendarLinkResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar-link.routes.schema';
import { GetCalendarConflictsResSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/calendar-conflicts.routes.schema';
import {
  BlockNightsInListingsBodySchema,
  GetHostOccupancyResSchema,
  HostRangeQuerySchema,
  ListHostBookingsResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/hosts.routes.schema';
import {
  GetImportedCalendarsResSchema,
  LinkOutsideCalendarsBodySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/imported-calendars.routes.schema';
import { CancelOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CancelOutsideStay/CancelOutsideStayCommandEvent';
import { CompleteOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CompleteOutsideStay/CompleteOutsideStayCommandEvent';
import { RecordOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/RecordOutsideStay/RecordOutsideStayCommandEvent';
import { SetChannelTouristTaxCommandEvent } from '@Contexts/Booking/Application/Commands/SetChannelTouristTax/SetChannelTouristTaxCommandEvent';
import { GetChannelTouristTaxesQueryHandler } from '@Contexts/Booking/Application/Queries/GetChannelTouristTaxes/GetChannelTouristTaxesQueryHandler';
import { GetOutsideEarningsQueryHandler } from '@Contexts/Booking/Application/Queries/GetOutsideEarnings/GetOutsideEarningsQueryHandler';
import { GetOutsideStaysQueryHandler } from '@Contexts/Booking/Application/Queries/GetOutsideStays/GetOutsideStaysQueryHandler';
import { GetTouristTaxToDeclareQueryHandler } from '@Contexts/Booking/Application/Queries/GetTouristTaxToDeclare/GetTouristTaxToDeclareQueryHandler';
import {
  CompleteOutsideStayBodySchema,
  GetChannelTouristTaxesResSchema,
  GetOutsideEarningsResSchema,
  GetOutsideStaysResSchema,
  GetTouristTaxToDeclareResSchema,
  OutsideEarningsQuerySchema,
  RecordOutsideStayBodySchema,
  SetChannelTouristTaxBodySchema,
  TouristTaxToDeclareQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/outside-stays.routes.schema';
import { MarkConversationReadCommandEvent } from '@Contexts/Messaging/Application/Commands/MarkConversationRead/MarkConversationReadCommandEvent';
import { ReportMessageCommandEvent } from '@Contexts/Messaging/Application/Commands/ReportMessage/ReportMessageCommandEvent';
import { SendMessageCommandEvent } from '@Contexts/Messaging/Application/Commands/SendMessage/SendMessageCommandEvent';
import { StartConversationCommandEvent } from '@Contexts/Messaging/Application/Commands/StartConversation/StartConversationCommandEvent';
import { GetConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetConversation/GetConversationQueryHandler';
import { GetMyConversationsQueryHandler } from '@Contexts/Messaging/Application/Queries/GetMyConversations/GetMyConversationsQueryHandler';
import { GetUnreadMessagesQueryHandler } from '@Contexts/Messaging/Application/Queries/GetUnreadMessages/GetUnreadMessagesQueryHandler';
import {
  GetConversationResSchema,
  GetMyConversationsResSchema,
  ReportMessageBodySchema,
  SendMessageBodySchema,
  StartConversationBodySchema,
  UnreadMessagesResSchema,
} from '@Contexts/Messaging/Presentation/API/REST/Routes/conversation.routes.schema';

import {
  answer,
  APPROVED_ACTION_INPUT,
  Operation,
  PendingOperation,
  str,
  withId,
  type Answers,
  type JsonSchema,
} from './table';

/**
 * The host's journey around their bookings (ADR 99, ADR 101): the calendar of a listing (blocked nights, the calendar's address, the
 * outside calendars it follows and their conflicts, the nights booked in a year), the bookings a host reads and decides on (a
 * request declined, or accepted on the person's approval), and the conversations with travellers. Each command answers the thing
 * as the caller reads it afterwards; the levels, the scopes and the approvals are the fragments' (`exposure/`).
 */
type Input = Record<string, unknown>;
type Build = (input: Input) => CommandEvent<unknown>;

async function publishThen(
  build: Build,
  input: Input,
  context: ExecutionContext,
  after: (result: unknown) => Promise<IResult<unknown>>,
): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(build(input), context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS) return Result.fail(new PendingOperation(operation.id));
  return after(operation.result?.data);
}

const items = <T>(result: IResult<T[]>): IResult<unknown> =>
  result.isFailure() ? result : Result.ok({ items: result.data });

const readCalendar = (
  application: Application,
  context: ExecutionContext,
  listingId: string,
  from: unknown,
  to: unknown,
) =>
  application
    .getModule('Booking')
    .getQuery(GetCalendarQueryHandler)
    .handle({ listingId, from: String(from), to: String(to) }, context)
    .then(items);

const readBooking = (application: Application, context: ExecutionContext, bookingId: string) =>
  application.getModule('Booking').getQuery(GetBookingQueryHandler).handle({ bookingId }, context);

const readConversation = (application: Application, context: ExecutionContext, id: string) =>
  application.getModule('Messaging').getQuery(GetConversationQueryHandler).handle({ id }, context);

const readOutsideStays = (application: Application, context: ExecutionContext, listingId: string) =>
  application.getModule('Booking').getQuery(GetOutsideStaysQueryHandler).handle({ listingId }, context).then(items);

/** The fields of a stay taken elsewhere the host gives: only those the call carries, so a field left out keeps its value. */
const OUTSIDE_FIELDS = ['channel', 'guestName', 'guests', 'amount', 'currency', 'notes'] as const;
const outsideDetails = (input: Input) =>
  Object.fromEntries(OUTSIDE_FIELDS.filter(field => field in input).map(field => [field, input[field]]));

const STAY_DONE: JsonSchema = {
  type: 'object',
  required: ['done', 'stayId'],
  properties: { done: { type: 'boolean' }, stayId: { type: 'string' } },
};

const query = (
  name: string,
  context: 'Booking' | 'Messaging',
  input: JsonSchema,
  output: Answers,
  run: Operation['run'],
  anonymous = false,
): Operation => ({ name, kind: 'query', context, anonymous, idempotent: true, input, output: answer(output), run });

export const hostOperations: Operation[] = [
  // The calendar of a listing.
  {
    name: 'BlockNights',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', NightRangeBodySchema as unknown as JsonSchema),
    output: answer(GetCalendarResSchema as unknown as Answers),
    command: input =>
      BlockNightsCommandEvent.set({
        listingId: String(input.listingId),
        from: String(input.from),
        to: String(input.to),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readCalendar(application, context, String(input.listingId), input.from, input.to),
      );
    },
  },
  {
    name: 'SetNightRestrictions',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', NightRestrictionsBodySchema as unknown as JsonSchema),
    output: answer(GetCalendarResSchema as unknown as Answers),
    command: input =>
      SetNightRestrictionsCommandEvent.set({
        listingId: String(input.listingId),
        from: String(input.from),
        to: String(input.to),
        ...(input.minNightsFromArrival !== undefined
          ? { minNightsFromArrival: input.minNightsFromArrival as number | null }
          : {}),
        ...(input.closedToArrival !== undefined ? { closedToArrival: input.closedToArrival as boolean } : {}),
        ...(input.closedToDeparture !== undefined ? { closedToDeparture: input.closedToDeparture as boolean } : {}),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readCalendar(application, context, String(input.listingId), input.from, input.to),
      );
    },
  },
  {
    name: 'UnblockNights',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', NightRangeBodySchema as unknown as JsonSchema),
    output: answer(GetCalendarResSchema as unknown as Answers),
    command: input =>
      UnblockNightsCommandEvent.set({
        listingId: String(input.listingId),
        from: String(input.from),
        to: String(input.to),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readCalendar(application, context, String(input.listingId), input.from, input.to),
      );
    },
  },
  {
    name: 'BlockNightsInListings',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: BlockNightsInListingsBodySchema as unknown as JsonSchema,
    output: {
      type: 'object',
      required: ['done', 'listingIds'],
      properties: { done: { type: 'boolean' }, listingIds: { type: 'array', items: { type: 'string' } } },
    },
    command: input =>
      BlockNightsInListingsCommandEvent.set({
        listingIds: input.listingIds as string[],
        from: String(input.from),
        to: String(input.to),
      }),
    async run(input, context) {
      return publishThen(this.command!, input, context, async () =>
        Result.ok({ done: true, listingIds: input.listingIds }),
      );
    },
  },
  {
    name: 'LinkOutsideCalendars',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', LinkOutsideCalendarsBodySchema as unknown as JsonSchema),
    output: answer(GetImportedCalendarsResSchema as unknown as Answers),
    command: input => LinkOutsideCalendarsCommandEvent.set({ listingId: String(input.listingId), urls: input.urls }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application
          .getModule('Booking')
          .getQuery(GetImportedCalendarsQueryHandler)
          .handle({ listingId: String(input.listingId) }, context)
          .then(items),
      );
    },
  },
  {
    // Answered at once, as the route is: the new address of the calendar file, as a path from the server root.
    name: 'RotateCalendarLink',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    output: answer(RotateCalendarLinkResSchema as unknown as Answers),
    command: input => RotateCalendarLinkCommandEvent.set({ listingId: String(input.listingId) }),
    async run(input, context, _application, served) {
      return publishThen(this.command!, input, context, async result =>
        Result.ok({ url: calendarUrl(served.api, (result as { secret: string }).secret) }),
      );
    },
  },
  query(
    'GetCalendarLink',
    'Booking',
    { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    GetCalendarLinkResSchema as unknown as Answers,
    async (input, context, application, served) => {
      const result = await application
        .getModule('Booking')
        .getQuery(GetCalendarLinkQueryHandler)
        .handle({ listingId: String(input.listingId) }, context);
      return result.isFailure() ? result : Result.ok({ url: calendarUrl(served.api, result.data.secret) });
    },
  ),
  query(
    'GetImportedCalendars',
    'Booking',
    { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    GetImportedCalendarsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetImportedCalendarsQueryHandler)
        .handle({ listingId: String(input.listingId) }, context)
        .then(items),
  ),
  query(
    'GetCalendarConflicts',
    'Booking',
    { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    GetCalendarConflictsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetCalendarConflictsQueryHandler)
        .handle({ listingId: String(input.listingId) }, context)
        .then(items),
  ),
  query(
    'GetNightsBooked',
    'Booking',
    withId('listingId', NightsBookedQuerySchema as unknown as JsonSchema),
    GetNightsBookedResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetNightsBookedQueryHandler)
        .handle({ listingId: String(input.listingId), year: String(input.year) }, context),
  ),
  // The bookings a host reads and decides on.
  query(
    'GetBooking',
    'Booking',
    { type: 'object', required: ['bookingId'], properties: { bookingId: { type: 'string' } } },
    GetBookingResSchema as unknown as Answers,
    (input, context, application) => readBooking(application, context, String(input.bookingId)),
  ),
  query(
    'GetBookingHistory',
    'Booking',
    { type: 'object', required: ['bookingId'], properties: { bookingId: { type: 'string' } } },
    GetBookingHistoryResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetBookingHistoryQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context)
        .then(items),
  ),
  query(
    'GetBookingConditions',
    'Booking',
    { type: 'object', required: ['bookingId'], properties: { bookingId: { type: 'string' } } },
    GetBookingConditionsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetBookingConditionsQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context)
        .then(items),
  ),
  query(
    'GetListingBookings',
    'Booking',
    { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    ListBookingsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetListingBookingsQueryHandler)
        .handle({ listingId: String(input.listingId) }, context)
        .then(items),
  ),
  query(
    'GetHostBookings',
    'Booking',
    HostRangeQuerySchema as unknown as JsonSchema,
    ListHostBookingsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetHostBookingsQueryHandler)
        .handle({ from: String(input.from), to: String(input.to) }, context)
        .then(items),
  ),
  query(
    'GetHostOccupancy',
    'Booking',
    HostRangeQuerySchema as unknown as JsonSchema,
    GetHostOccupancyResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetHostOccupancyQueryHandler)
        .handle({ from: String(input.from), to: String(input.to) }, context)
        .then(items),
  ),
  // The stays taken elsewhere (the outside-stays storm): each command answers as the caller reads the thing afterwards.
  {
    name: 'RecordOutsideStay',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', RecordOutsideStayBodySchema as unknown as JsonSchema),
    output: answer(GetOutsideStaysResSchema as unknown as Answers),
    command: input =>
      RecordOutsideStayCommandEvent.set({
        ...outsideDetails(input),
        listingId: String(input.listingId),
        from: String(input.from),
        to: String(input.to),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readOutsideStays(application, context, String(input.listingId)),
      );
    },
  },
  {
    name: 'CompleteOutsideStay',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: withId('stayId', CompleteOutsideStayBodySchema as unknown as JsonSchema),
    output: STAY_DONE,
    command: input => CompleteOutsideStayCommandEvent.set({ ...outsideDetails(input), id: String(input.stayId) }),
    async run(input, context) {
      return publishThen(this.command!, input, context, async () => Result.ok({ done: true, stayId: input.stayId }));
    },
  },
  {
    name: 'CancelOutsideStay',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: { type: 'object', required: ['stayId'], properties: { stayId: { type: 'string' } } },
    output: STAY_DONE,
    command: input => CancelOutsideStayCommandEvent.set({ id: String(input.stayId) }),
    async run(input, context) {
      return publishThen(this.command!, input, context, async () => Result.ok({ done: true, stayId: input.stayId }));
    },
  },
  {
    name: 'SetChannelTouristTax',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: withId('channel', SetChannelTouristTaxBodySchema as unknown as JsonSchema),
    output: answer(GetChannelTouristTaxesResSchema as unknown as Answers),
    command: input =>
      SetChannelTouristTaxCommandEvent.set({ channel: String(input.channel), collects: input.collects as boolean }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application.getModule('Booking').getQuery(GetChannelTouristTaxesQueryHandler).handle({}, context).then(items),
      );
    },
  },
  query(
    'GetOutsideStays',
    'Booking',
    { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    GetOutsideStaysResSchema as unknown as Answers,
    (input, context, application) => readOutsideStays(application, context, String(input.listingId)),
  ),
  query(
    'GetChannelTouristTaxes',
    'Booking',
    { type: 'object', properties: {} },
    GetChannelTouristTaxesResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Booking').getQuery(GetChannelTouristTaxesQueryHandler).handle({}, context).then(items),
  ),
  query(
    'GetOutsideEarnings',
    'Booking',
    OutsideEarningsQuerySchema as unknown as JsonSchema,
    GetOutsideEarningsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetOutsideEarningsQueryHandler)
        .handle({ year: String(input.year), currency: str(input.currency) }, context)
        .then(items),
  ),
  query(
    'GetTouristTaxToDeclare',
    'Booking',
    TouristTaxToDeclareQuerySchema as unknown as JsonSchema,
    GetTouristTaxToDeclareResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetTouristTaxToDeclareQueryHandler)
        .handle({ year: String(input.year) }, context)
        .then(items),
  ),
  {
    name: 'DeclineBookingRequest',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: { type: 'object', required: ['bookingId'], properties: { bookingId: { type: 'string' } } },
    output: answer(GetBookingResSchema as unknown as Answers),
    command: input => DeclineBookingRequestCommandEvent.set({ bookingId: String(input.bookingId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readBooking(application, context, String(input.bookingId)),
      );
    },
  },
  {
    name: 'AcceptBookingRequest',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT('bookingId', 'The request to accept', 'acceptance'),
    output: answer(GetBookingResSchema as unknown as Answers),
    command: input =>
      AcceptBookingRequestCommandEvent.set({ bookingId: String(input.bookingId), approvalId: str(input.approvalId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(input, _result, context, application) {
      return readBooking(application, context, String(input.bookingId));
    },
  },
  // The conversations with travellers.
  {
    name: 'StartConversation',
    kind: 'command',
    context: 'Messaging',
    anonymous: false,
    idempotent: false,
    input: StartConversationBodySchema as unknown as JsonSchema,
    output: answer(GetConversationResSchema as unknown as Answers),
    command: input =>
      StartConversationCommandEvent.set({
        listingId: String(input.listingId),
        text: String(input.text),
        bookingId: str(input.bookingId) ?? null,
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result =>
        readConversation(application, context, (result as { id: string }).id),
      );
    },
  },
  {
    name: 'SendMessage',
    kind: 'command',
    context: 'Messaging',
    anonymous: false,
    idempotent: false,
    input: withId('conversationId', SendMessageBodySchema as unknown as JsonSchema),
    output: answer(GetConversationResSchema as unknown as Answers),
    command: input =>
      SendMessageCommandEvent.set({
        conversationId: String(input.conversationId),
        text: String(input.text),
        attachmentIds: (input.attachmentIds as string[] | undefined) ?? [],
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readConversation(application, context, String(input.conversationId)),
      );
    },
  },
  {
    name: 'MarkConversationRead',
    kind: 'command',
    context: 'Messaging',
    anonymous: false,
    idempotent: false,
    input: { type: 'object', required: ['conversationId'], properties: { conversationId: { type: 'string' } } },
    output: answer(GetConversationResSchema as unknown as Answers),
    command: input => MarkConversationReadCommandEvent.set({ conversationId: String(input.conversationId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readConversation(application, context, String(input.conversationId)),
      );
    },
  },
  {
    name: 'ReportMessage',
    kind: 'command',
    context: 'Messaging',
    anonymous: false,
    idempotent: false,
    input: withId('messageId', ReportMessageBodySchema as unknown as JsonSchema),
    output: {
      type: 'object',
      required: ['done', 'messageId'],
      properties: { done: { type: 'boolean' }, messageId: { type: 'string' } },
    },
    command: input =>
      ReportMessageCommandEvent.set({ messageId: String(input.messageId), reason: String(input.reason) }),
    async run(input, context) {
      return publishThen(this.command!, input, context, async () =>
        Result.ok({ done: true, messageId: input.messageId }),
      );
    },
  },
  query(
    'GetMyConversations',
    'Messaging',
    { type: 'object', properties: {} },
    GetMyConversationsResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Messaging').getQuery(GetMyConversationsQueryHandler).handle({}, context).then(items),
  ),
  query(
    'GetConversation',
    'Messaging',
    { type: 'object', required: ['conversationId'], properties: { conversationId: { type: 'string' } } },
    GetConversationResSchema as unknown as Answers,
    (input, context, application) => readConversation(application, context, String(input.conversationId)),
  ),
  query(
    'GetUnreadMessages',
    'Messaging',
    { type: 'object', properties: {} },
    UnreadMessagesResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Messaging').getQuery(GetUnreadMessagesQueryHandler).handle({}, context),
  ),
];
