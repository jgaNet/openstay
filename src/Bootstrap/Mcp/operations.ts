import { NotFoundException, Result } from '@Architecture/Domain';
import { awaitOperation, OperationStatus } from '@Architecture/Application';

import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import { GetStayPriceQueryHandler } from '@Contexts/Booking/Application/Queries/GetStayPrice/GetStayPriceQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';
import { GetBookingRefundsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingRefunds/GetBookingRefundsQueryHandler';
import { GetRefundPreviewQueryHandler } from '@Contexts/Payments/Application/Queries/GetRefundPreview/GetRefundPreviewQueryHandler';
import {
  BookingRefundsResSchema,
  RefundBookingBodySchema,
  RefundPreviewResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes.schema';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import {
  BookStayBodySchema,
  GetBookingResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes.schema';
import { RequestApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestApproval/RequestApprovalCommandEvent';
import {
  RequestApprovalBodySchema,
  RequestApprovalResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/approvals.routes.schema';
import {
  CalendarQuerySchema,
  GetCalendarResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes.schema';
import {
  GetQuoteResSchema,
  GetStayPriceResSchema,
  QuoteBodySchema,
  StayPriceQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/quotes.routes.schema';
import {
  SearchListingsResSchema,
  SearchQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/search.routes.schema';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetListingResSchema } from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';
import { GetRatesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetRates/GetRatesQueryHandler';
import { GetRatesResSchema } from '@Contexts/Pricing/Presentation/API/REST/Routes/rates.routes.schema';
import { GetHostRatingQueryHandler } from '@Contexts/Reviews/Application/Queries/GetHostRating/GetHostRatingQueryHandler';
import { GetListingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetListingReviews/GetListingReviewsQueryHandler';
import { GetTransparencyQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetTransparency/GetTransparencyQueryHandler';
import {
  GetTransparencyQuerySchema,
  GetTransparencyResSchema,
} from '@Contexts/Sustainability/Presentation/API/REST/Routes/transparency.routes.schema';

import {
  answer,
  APPROVED_ACTION_INPUT,
  listed,
  Operation,
  PendingOperation,
  str,
  withLanguage,
  type Answers,
  type JsonSchema,
} from './table';
import { listingOperations } from './listingOperations';
import { hostOperations } from './hostOperations';
import { moneyOperations } from './moneyOperations';
import { travellerOperations } from './travellerOperations';
import { distributionOperations } from './distributionOperations';
import { hotelOperations } from './hotelOperations';
import { moderationOperations } from './moderationOperations';
import { activationOperations } from './activationOperations';
import { teamOperations } from './teamOperations';
import { agendaOperations, tripOperations } from './tripOperations';
import { approvalOperations } from './approvalOperations';
import { actingOperations } from './actingOperations';
import { passportOperations } from './passportOperations';
import { directChannelOperations } from './directChannelOperations';

/**
 * The transport's table (ADR 99): the operations an MCP tool may stand for, each with the module that answers it,
 * the schema of its input and of its answer — the route's schemas, imported, never copied — and how it runs: a
 * query through the handler the Module lists, a command published on the bus and waited for with
 * `awaitOperation()`, as a route does. One entry per operation, as HTTP has one route per operation; what the entry
 * says about the channel (its name, its risk, its caller) is the fragment's, under `exposure/` (ADR 101).
 *
 * An entry maps the tool's input to the handler's input the way the controller maps the request: the route's
 * query string is text and the domain reads it (`guests` is the one number the search controller parses); the
 * reader's language is a field, since a tool has no `Accept-Language` header. A result that is a list is answered
 * under `items`, because a tool's structured answer is an object.
 */
export { PendingOperation } from './table';
export type { Operation, JsonSchema } from './table';

const coreOperations: Operation[] = [
  {
    name: 'SearchListings',
    kind: 'query',
    context: 'Booking',
    anonymous: true,
    idempotent: true,
    input: withLanguage(SearchQuerySchema as unknown as JsonSchema),
    output: answer({
      type: 'object',
      required: ['order', 'listings'],
      properties: {
        order: { type: 'string' },
        listings: (SearchListingsResSchema as unknown as { 200: JsonSchema })[200],
      },
    }),
    async run(input, context, application) {
      const { language, guests, ...rest } = input;
      return application
        .getModule('Booking')
        .getQuery(SearchListingsQueryHandler)
        .handle(
          { ...rest, guests: guests === undefined ? undefined : Number(guests), acceptLanguage: str(language) ?? null },
          context,
        );
    },
  },
  {
    name: 'GetListing',
    kind: 'query',
    context: 'Listings',
    anonymous: true,
    idempotent: true,
    input: withLanguage({ type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } }),
    output: answer(GetListingResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Listings')
        .getQuery(GetListingQueryHandler)
        .handle({ listingId: String(input.listingId), acceptLanguage: str(input.language) ?? null }, context);
    },
  },
  {
    name: 'GetCalendar',
    kind: 'query',
    context: 'Booking',
    anonymous: true,
    idempotent: true,
    input: {
      type: 'object',
      required: ['listingId', ...((CalendarQuerySchema as unknown as { required: string[] }).required ?? [])],
      properties: {
        listingId: { type: 'string' },
        ...(CalendarQuerySchema as unknown as { properties: JsonSchema }).properties,
      },
    },
    output: answer(GetCalendarResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Booking')
        .getQuery(GetCalendarQueryHandler)
        .handle({ listingId: String(input.listingId), from: String(input.from), to: String(input.to) }, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetListingReviews',
    kind: 'query',
    context: 'Reviews',
    anonymous: true,
    idempotent: true,
    input: { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    // The route declares no answer schema; the tool answers the read model as JSON, under `items`.
    async run(input, context, application) {
      const result = await application
        .getModule('Reviews')
        .getQuery(GetListingReviewsQueryHandler)
        .handle({ listingId: String(input.listingId) }, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetHostRating',
    kind: 'query',
    context: 'Reviews',
    anonymous: true,
    idempotent: true,
    input: { type: 'object', required: ['hostId'], properties: { hostId: { type: 'string' } } },
    output: {
      type: 'object',
      required: ['overall', 'count'],
      properties: { overall: { type: ['number', 'null'] }, count: { type: 'integer' } },
    },
    async run(input, context, application) {
      return application
        .getModule('Reviews')
        .getQuery(GetHostRatingQueryHandler)
        .handle({ hostId: String(input.hostId) }, context);
    },
  },
  {
    name: 'GetTransparency',
    kind: 'query',
    context: 'Sustainability',
    anonymous: true,
    idempotent: true,
    input: GetTransparencyQuerySchema as unknown as JsonSchema,
    output: answer(GetTransparencyResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Sustainability')
        .getQuery(GetTransparencyQueryHandler)
        .handle({ month: String(input.month) }, context);
    },
  },
  {
    name: 'GetRates',
    kind: 'query',
    context: 'Pricing',
    anonymous: true,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(GetRatesResSchema as unknown as Answers),
    async run(_input, context, application) {
      return application.getModule('Pricing').getQuery(GetRatesQueryHandler).handle({}, context);
    },
  },
  {
    name: 'GetStayPrice',
    kind: 'query',
    context: 'Booking',
    anonymous: true,
    idempotent: true,
    input: {
      type: 'object',
      required: ['listingId', ...((StayPriceQuerySchema as unknown as { required: string[] }).required ?? [])],
      properties: {
        listingId: { type: 'string' },
        ...(StayPriceQuerySchema as unknown as { properties: JsonSchema }).properties,
      },
    },
    output: answer(GetStayPriceResSchema as unknown as Answers),
    // The counts are read as numbers here, as the route's controller reads its query string (ADR 102).
    async run(input, context, application) {
      const { listingId, checkIn, checkOut, guests, children, sleepers, code } = input;
      return application
        .getModule('Booking')
        .getQuery(GetStayPriceQueryHandler)
        .handle(
          {
            listingId: String(listingId),
            checkIn,
            checkOut,
            guests: guests === undefined ? undefined : Number(guests),
            children: children === undefined ? undefined : Number(children),
            sleepers: sleepers === undefined ? undefined : Number(sleepers),
            code,
          },
          context,
        );
    },
  },
  {
    name: 'QuoteStay',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: QuoteBodySchema as unknown as JsonSchema,
    output: answer(GetQuoteResSchema as unknown as Answers),
    command: input => QuoteStayCommandEvent.set(input as unknown as QuoteStayPayload),
    // Published and waited for, as a route answered at once does (ADR 36); the quote is then read as the traveller
    // reads it, so the tool answers the quote itself and not only its id.
    async run(input, context, application) {
      const operation = await awaitOperation(context.eventBus.publish(this.command!(input), context));
      if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
      if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
        return Result.fail(new PendingOperation(operation.id));
      const { id } = operation.result.data as { id: string };
      return application.getModule('Booking').getQuery(GetQuoteQueryHandler).handle({ quoteId: id }, context);
    },
  },
  {
    name: 'RequestApproval',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: false,
    // An approval is always asked of the person behind the assistant, never of the account an administrator acts as (ADR 158).
    asAdministrator: true,
    input: RequestApprovalBodySchema as unknown as JsonSchema,
    output: answer(RequestApprovalResSchema[201] as unknown as JsonSchema),
    command: input => RequestApprovalCommandEvent.set(input as unknown as RequestApprovalPayload),
    // Answered at once, as the route is: the approval's id, the page of Akoste's to hand the person, and the expiry.
    async run(input, context) {
      const operation = await awaitOperation(context.eventBus.publish(this.command!(input), context));
      if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
      if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
        return Result.fail(new PendingOperation(operation.id));
      return operation.result;
    },
  },
  {
    name: 'BookStay',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: true,
    approvable: true,
    // The route's body, and what its controller reads from the headers: the idempotency key. The approval is the body's (ADR 100).
    input: {
      ...(BookStayBodySchema as unknown as JsonSchema),
      properties: {
        ...(BookStayBodySchema as unknown as { properties: Record<string, unknown> }).properties,
        idempotencyKey: {
          type: 'string',
          description:
            'A key of your own: the same key books once and answers the same booking again; without one, a quote books once',
        },
      },
    },
    output: answer(GetBookingResSchema as unknown as Answers),
    command: input =>
      BookStayCommandEvent.set({
        quoteId: String(input.quoteId),
        approvalId: str(input.approvalId),
        idempotencyKey: str(input.idempotencyKey),
        introduction: str(input.introduction),
        eventType: str(input.eventType),
      }),
    // Published and waited for; the booking is then read as the traveller reads it, so the tool answers the booking itself.
    async run(input, context, application) {
      const operation = await awaitOperation(context.eventBus.publish(this.command!(input), context));
      if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
      if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
        return Result.fail(new PendingOperation(operation.id));
      return this.answer!(input, operation.result.data, context, application);
    },
    async answer(_input, result, context, application) {
      const { id } = result as { id: string };
      return application.getModule('Booking').getQuery(GetBookingQueryHandler).handle({ bookingId: id }, context);
    },
  },
  {
    name: 'CancelBooking',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT('bookingId', 'The booking to cancel', 'cancellation'),
    output: answer(GetBookingResSchema as unknown as Answers),
    command: input =>
      CancelBookingCommandEvent.set({ bookingId: String(input.bookingId), approvalId: str(input.approvalId) }),
    // Published and waited for; the booking is then read as the caller reads it, cancelled, with what is owed back.
    async run(input, context, application) {
      const operation = await awaitOperation(context.eventBus.publish(this.command!(input), context));
      if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
      if (operation.status !== OperationStatus.SUCCESS) return Result.fail(new PendingOperation(operation.id));
      return this.answer!(input, operation.result?.data, context, application);
    },
    async answer(input, _result, context, application) {
      return application
        .getModule('Booking')
        .getQuery(GetBookingQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context);
    },
  },
  {
    name: 'PublishListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withLanguage(APPROVED_ACTION_INPUT('listingId', 'The listing to publish', 'publication')),
    output: answer(GetListingResSchema as unknown as Answers),
    command: input =>
      PublishListingCommandEvent.set({ listingId: String(input.listingId), approvalId: str(input.approvalId) }),
    // Published and waited for; the listing is then read as anyone reads it, published.
    async run(input, context, application) {
      const operation = await awaitOperation(context.eventBus.publish(this.command!(input), context));
      if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
      if (operation.status !== OperationStatus.SUCCESS) return Result.fail(new PendingOperation(operation.id));
      return this.answer!(input, operation.result?.data, context, application);
    },
    async answer(input, _result, context, application) {
      return application
        .getModule('Listings')
        .getQuery(GetListingQueryHandler)
        .handle({ listingId: String(input.listingId), acceptLanguage: str(input.language) ?? null }, context);
    },
  },
  {
    name: 'GetRefundPreview',
    kind: 'query',
    context: 'Payments',
    anonymous: false,
    idempotent: true,
    // The route's query string: the amount is text there, and the domain reads it.
    input: {
      type: 'object',
      required: ['bookingId', 'amount'],
      properties: {
        bookingId: { type: 'string' },
        amount: { type: ['number', 'string'], description: 'The refund asked, in cents' },
      },
    },
    output: answer(RefundPreviewResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Payments')
        .getQuery(GetRefundPreviewQueryHandler)
        .handle({ bookingId: String(input.bookingId), amount: String(input.amount) }, context);
    },
  },
  {
    name: 'RefundBooking',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    approvable: true,
    // The route's body, and the booking its path names.
    input: {
      ...(RefundBookingBodySchema as unknown as JsonSchema),
      required: ['bookingId', 'amount', 'reason'],
      properties: {
        bookingId: { type: 'string' },
        ...(RefundBookingBodySchema as unknown as { properties: Record<string, unknown> }).properties,
      },
    },
    output: answer((BookingRefundsResSchema as unknown as { 200: { items: JsonSchema } })[200].items),
    command: input =>
      RefundBookingCommandEvent.set({
        bookingId: String(input.bookingId),
        amount: input.amount as number,
        reason: String(input.reason),
        approvalId: str(input.approvalId),
      }),
    // Published and waited for; the refund is then read among the booking's, as the parties read them, and answered.
    async run(input, context, application) {
      const operation = await awaitOperation(context.eventBus.publish(this.command!(input), context));
      if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
      if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
        return Result.fail(new PendingOperation(operation.id));
      const answered = await this.answer!(input, operation.result.data, context, application);
      return answered.isFailure() && answered.error instanceof NotFoundException
        ? Result.fail(new PendingOperation(operation.id))
        : answered;
    },
    async answer(input, result, context, application) {
      const { id } = result as { id: string };
      const refunds = await application
        .getModule('Payments')
        .getQuery(GetBookingRefundsQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context);
      if (refunds.isFailure()) return refunds;
      const refund = (refunds.data as { id: string }[]).find(each => each.id === id);
      return refund
        ? Result.ok(refund)
        : Result.fail(new NotFoundException('Payments', 'The refund is not read yet', { id }));
    },
  },
];

/** An approval's command payload, as the route's body schema describes it. */
type RequestApprovalPayload = {
  operation: string;
  intentionId: string;
  digest: string;
  expiresAt: string;
  arguments?: Record<string, unknown>;
};

/** The quote's command payload, as the route's body schema describes it (checked by the tool's input schema before it is built). */
type QuoteStayPayload = {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children?: number;
  code?: string;
};

/** The whole table: the operations of phases 1 to 3, the host's journey (listings and prices; calendar, bookings, messages; money, reviews, account), the traveller's, the
 * administrators' decisions (ADR 117), the conversations with the Akoste team (ADR 133), and the reads of an approval (ADR 119). */
export const operations: Operation[] = [
  ...coreOperations,
  ...listingOperations,
  ...hostOperations,
  ...moneyOperations,
  ...travellerOperations,
  ...hotelOperations,
  ...distributionOperations,
  ...moderationOperations,
  ...activationOperations,
  ...teamOperations,
  ...tripOperations,
  ...agendaOperations,
  ...approvalOperations,
  ...actingOperations,
  ...passportOperations,
  ...directChannelOperations,
];
