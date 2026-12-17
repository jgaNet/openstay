import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { ChangeBookingDatesCommandEvent } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandEvent';
import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { ConfirmArrivalCommandEvent } from '@Contexts/Booking/Application/Commands/ConfirmArrival/ConfirmArrivalCommandEvent';
import { GetArrivalInstructionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetArrivalInstructions/GetArrivalInstructionsQueryHandler';
import { GetArrivalInstructionsResSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes.schema';
import { GetDateChangePreviewQueryHandler } from '@Contexts/Booking/Application/Queries/GetDateChangePreview/GetDateChangePreviewQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';
import { GetMyHoldsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyHolds/GetMyHoldsQueryHandler';
import { GetMyQuotesQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyQuotes/GetMyQuotesQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import {
  ChangeBookingDatesBodySchema,
  DateChangePreviewResSchema,
  GetBookingResSchema,
  ListBookingsResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes.schema';
import { HoldBodySchema, MyHoldsResSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/holds.routes.schema';
import {
  GetMyQuotesResSchema,
  GetQuoteResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/quotes.routes.schema';
import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';
import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';
import { GetMyFavouritesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyFavourites/GetMyFavouritesQueryHandler';
import { GetFavouritesResSchema } from '@Contexts/Listings/Presentation/API/REST/Routes/favourites.routes.schema';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { GetMyReceiptsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyReceipts/GetMyReceiptsQueryHandler';
import { GetPaymentInstructionsQueryHandler } from '@Contexts/Payments/Application/Queries/GetPaymentInstructions/GetPaymentInstructionsQueryHandler';
import { GetPaymentInstructionsResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/bank-details.routes.schema';
import { GetMyReceiptsResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/receipts.routes.schema';
import { ReviewStayCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewStay/ReviewStayCommandEvent';
import { GetBookingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetBookingReviews/GetBookingReviewsQueryHandler';
import { GetReviewRulesQueryHandler } from '@Contexts/Reviews/Application/Queries/GetReviewRules/GetReviewRulesQueryHandler';
import { ReviewBodySchema } from '@Contexts/Reviews/Presentation/API/REST/Routes/reviews.routes';
import { OpenClaimCommandEvent } from '@Contexts/Support/Application/Commands/OpenClaim/OpenClaimCommandEvent';
import { OpenDamageClaimCommandEvent } from '@Contexts/Support/Application/Commands/OpenDamageClaim/OpenDamageClaimCommandEvent';
import { GetClaimQueryHandler } from '@Contexts/Support/Application/Queries/GetClaim/GetClaimQueryHandler';
import {
  GetClaimResSchema,
  OpenClaimBodySchema,
} from '@Contexts/Support/Presentation/API/REST/Routes/claims.routes.schema';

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
 * The traveller's journey (ADR 99, ADR 101), beside the quote and the booking of the earlier phases: the nights they hold and
 * release, their quotes, holds and bookings, their favourites, what they owe and were given (the instructions of a direct
 * transfer, their receipts), the review they write of a stay, the arrival they confirm and its instructions, the claim they open. Paying starts on the person's approval, bound
 * to the payment as it stands, and the person pays at the provider's page the tool answers (ADR 112); changing a booking's dates
 * runs on the person's approval, bound to the intention `preview_date_change` prepares (ADR 100).
 */
type Input = Record<string, unknown>;
type Build = (input: Input) => CommandEvent<unknown>;
const NOTHING: JsonSchema = { type: 'object', properties: {} };
const ONE = (field: string): JsonSchema => ({
  type: 'object',
  required: [field],
  properties: { [field]: { type: 'string' } },
});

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

const readHolds = (application: Application, context: ExecutionContext) =>
  application.getModule('Booking').getQuery(GetMyHoldsQueryHandler).handle(undefined, context).then(items);
const readFavourites = (application: Application, context: ExecutionContext) =>
  application.getModule('Listings').getQuery(GetMyFavouritesQueryHandler).handle(undefined, context).then(items);

const query = (
  name: string,
  context: string,
  input: JsonSchema,
  output: Answers | undefined,
  run: Operation['run'],
  anonymous = false,
): Operation => ({
  name,
  kind: 'query',
  context,
  anonymous,
  idempotent: true,
  input,
  ...(output ? { output: answer(output) } : {}),
  run,
});

export const travellerOperations: Operation[] = [
  // The nights a traveller holds while deciding.
  {
    name: 'HoldNights',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: HoldBodySchema as unknown as JsonSchema,
    output: answer(MyHoldsResSchema as unknown as Answers),
    command: input =>
      HoldNightsCommandEvent.set({
        listingId: String(input.listingId),
        checkIn: String(input.checkIn),
        checkOut: String(input.checkOut),
        guests: input.guests as number,
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () => readHolds(application, context));
    },
  },
  {
    name: 'ReleaseHold',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    input: ONE('holdId'),
    output: answer(MyHoldsResSchema as unknown as Answers),
    command: input => ReleaseHoldCommandEvent.set({ holdId: String(input.holdId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () => readHolds(application, context));
    },
  },
  query('GetMyHolds', 'Booking', NOTHING, MyHoldsResSchema as unknown as Answers, (_input, context, application) =>
    readHolds(application, context),
  ),
  // Their quotes and bookings.
  query('GetMyQuotes', 'Booking', NOTHING, GetMyQuotesResSchema as unknown as Answers, (_input, context, application) =>
    application.getModule('Booking').getQuery(GetMyQuotesQueryHandler).handle({}, context).then(items),
  ),
  query(
    'GetQuote',
    'Booking',
    {
      type: 'object',
      required: ['quoteId'],
      properties: {
        quoteId: { type: 'string' },
        display: {
          type: 'string',
          description: 'A currency (CHF, EUR, GBP, JPY) the total is also shown in, indicatively',
        },
      },
    },
    GetQuoteResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetQuoteQueryHandler)
        .handle({ quoteId: String(input.quoteId), display: str(input.display) }, context),
  ),
  query(
    'GetMyBookings',
    'Booking',
    NOTHING,
    ListBookingsResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Booking').getQuery(GetMyBookingsQueryHandler).handle(undefined, context).then(items),
  ),
  // Moving a booking to other dates: previewed, then changed on the person's approval (ADR 100).
  query(
    'GetDateChangePreview',
    'Booking',
    {
      type: 'object',
      required: ['bookingId', 'checkIn', 'checkOut'],
      properties: {
        bookingId: { type: 'string' },
        checkIn: { type: 'string', description: 'The new check-in, YYYY-MM-DD' },
        checkOut: { type: 'string', description: 'The new check-out, YYYY-MM-DD' },
      },
    },
    DateChangePreviewResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetDateChangePreviewQueryHandler)
        .handle({ bookingId: String(input.bookingId), checkIn: input.checkIn, checkOut: input.checkOut }, context),
  ),
  {
    name: 'ChangeBookingDates',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('bookingId', ChangeBookingDatesBodySchema as unknown as JsonSchema),
    output: answer(GetBookingResSchema as unknown as Answers),
    command: input =>
      ChangeBookingDatesCommandEvent.set({
        bookingId: String(input.bookingId),
        checkIn: String(input.checkIn),
        checkOut: String(input.checkOut),
        approvalId: str(input.approvalId),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(input, _result, context, application) {
      return application
        .getModule('Booking')
        .getQuery(GetBookingQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context);
    },
  },
  // Their favourites.
  {
    name: 'FavouriteListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: ONE('listingId'),
    output: answer(GetFavouritesResSchema as unknown as Answers),
    command: input => FavouriteListingCommandEvent.set({ listingId: String(input.listingId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () => readFavourites(application, context));
    },
  },
  {
    name: 'UnfavouriteListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: ONE('listingId'),
    output: answer(GetFavouritesResSchema as unknown as Answers),
    command: input => UnfavouriteListingCommandEvent.set({ listingId: String(input.listingId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () => readFavourites(application, context));
    },
  },
  query(
    'GetMyFavourites',
    'Listings',
    NOTHING,
    GetFavouritesResSchema as unknown as Answers,
    (_input, context, application) => readFavourites(application, context),
  ),
  // What they owe and were given.
  query(
    'GetPaymentInstructions',
    'Payments',
    ONE('bookingId'),
    GetPaymentInstructionsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Payments')
        .getQuery(GetPaymentInstructionsQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context),
  ),
  {
    // Answers what the route's operation answers: the provider's payment id and the page the person pays on (ADR 112).
    name: 'PayBooking',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT('bookingId', 'The booking whose payment the person pays at the provider', 'payment'),
    output: {
      type: 'object',
      required: ['paymentId', 'payUrl'],
      properties: {
        paymentId: { type: 'string', description: 'The provider’s payment id' },
        payUrl: { type: 'string', description: 'The provider’s page where the person pays: hand it to them' },
        actionUrl: {
          type: 'string',
          description: 'The page to act on, while the payment requires the person’s action',
        },
      },
    },
    command: input =>
      PayBookingCommandEvent.set({ bookingId: String(input.bookingId), approvalId: str(input.approvalId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  query(
    'GetMyReceipts',
    'Payments',
    NOTHING,
    GetMyReceiptsResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetMyReceiptsQueryHandler).handle(undefined, context).then(items),
  ),
  // The review of a stay, and the rules it follows.
  {
    name: 'ReviewStay',
    kind: 'command',
    context: 'Reviews',
    anonymous: false,
    idempotent: false,
    input: withId('bookingId', ReviewBodySchema as unknown as JsonSchema),
    command: input =>
      ReviewStayCommandEvent.set({
        bookingId: String(input.bookingId),
        cleanliness: input.cleanliness as number,
        accuracy: input.accuracy as number,
        communication: input.communication as number,
        comment: String(input.comment),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application
          .getModule('Reviews')
          .getQuery(GetBookingReviewsQueryHandler)
          .handle({ bookingId: String(input.bookingId) }, context),
      );
    },
  },
  query(
    'GetReviewRules',
    'Reviews',
    NOTHING,
    undefined,
    (_input, context, application) =>
      application.getModule('Reviews').getQuery(GetReviewRulesQueryHandler).handle(undefined, context),
    true,
  ),
  // The claim a traveller opens on a stay.
  {
    // Answered at once, as the route is: the claim as it stands.
    name: 'OpenClaim',
    kind: 'command',
    context: 'Support',
    anonymous: false,
    idempotent: false,
    input: withId('bookingId', OpenClaimBodySchema as unknown as JsonSchema),
    output: answer(GetClaimResSchema as unknown as Answers),
    command: input =>
      OpenClaimCommandEvent.set({
        bookingId: String(input.bookingId),
        amount: input.amount as number,
        description: String(input.description),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result =>
        application
          .getModule('Support')
          .getQuery(GetClaimQueryHandler)
          .handle({ id: (result as { id: string }).id }, context),
      );
    },
  },
  {
    // The host side's damage claim against an event venue's deposit (the event-venues storm), answered at once as a claim is.
    name: 'OpenDamageClaim',
    kind: 'command',
    context: 'Support',
    anonymous: false,
    idempotent: false,
    input: withId('bookingId', OpenClaimBodySchema as unknown as JsonSchema),
    output: answer(GetClaimResSchema as unknown as Answers),
    command: input =>
      OpenDamageClaimCommandEvent.set({
        bookingId: String(input.bookingId),
        amount: input.amount as number,
        description: String(input.description),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result =>
        application
          .getModule('Support')
          .getQuery(GetClaimQueryHandler)
          .handle({ id: (result as { id: string }).id }, context),
      );
    },
  },
  // The arrival of a paid stay: its instructions, and the traveller's confirmation that releases the host's payout (ADR 118).
  query(
    'GetArrivalInstructions',
    'Booking',
    ONE('bookingId'),
    GetArrivalInstructionsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Booking')
        .getQuery(GetArrivalInstructionsQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context),
  ),
  {
    // Answered once decided: the arrival as it now stands, settled.
    name: 'ConfirmArrival',
    kind: 'command',
    context: 'Booking',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT(
      'bookingId',
      'The paid stay whose traveller says they are in',
      'confirmation of arrival',
    ),
    output: answer(GetArrivalInstructionsResSchema as unknown as Answers),
    command: input =>
      ConfirmArrivalCommandEvent.set({ bookingId: String(input.bookingId), approvalId: str(input.approvalId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(input, _result, context, application) {
      return application
        .getModule('Booking')
        .getQuery(GetArrivalInstructionsQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context);
    },
  },
];
