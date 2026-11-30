import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import { GetStayPriceQueryHandler } from '@Contexts/Booking/Application/Queries/GetStayPrice/GetStayPriceQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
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
import { AddListingPhotoFromUrlCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhotoFromUrl/AddListingPhotoFromUrlCommandEvent';
import { ReorderListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/ReorderListingPhotos/ReorderListingPhotosCommandEvent';
import { RemoveListingPhotoCommandEvent } from '@Contexts/Listings/Application/Commands/RemoveListingPhoto/RemoveListingPhotoCommandEvent';
import {
  AddListingPhotoFromUrlBodySchema,
  AddListingPhotoResultSchema,
  GetListingResSchema,
  ListingPhotosResultSchema,
  ReorderListingPhotosBodySchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';
import { GetRatesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetRates/GetRatesQueryHandler';
import { GetRatesResSchema } from '@Contexts/Pricing/Presentation/API/REST/Routes/rates.routes.schema';
import { GetHostRatingQueryHandler } from '@Contexts/Reviews/Application/Queries/GetHostRating/GetHostRatingQueryHandler';
import { GetListingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetListingReviews/GetListingReviewsQueryHandler';
import { GetTransparencyQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetTransparency/GetTransparencyQueryHandler';
import {
  GetTransparencyQuerySchema,
  GetTransparencyResSchema,
} from '@Contexts/Sustainability/Presentation/API/REST/Routes/transparency.routes.schema';

import { AddRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/AddRoomType/AddRoomTypeCommandEvent';
import { AddUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/AddUnits/AddUnitsCommandEvent';
import { AllotRoomsCommandEvent } from '@Contexts/Hotels/Application/Commands/AllotRooms/AllotRoomsCommandEvent';
import { BlockUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/BlockUnits/BlockUnitsCommandEvent';
import { LocateEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/LocateEstablishment/LocateEstablishmentCommandEvent';
import { OpenEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/OpenEstablishment/OpenEstablishmentCommandEvent';
import { SetRoomTypePriceCommandEvent } from '@Contexts/Hotels/Application/Commands/SetRoomTypePrice/SetRoomTypePriceCommandEvent';
import { GetRoomTypeQueryHandler } from '@Contexts/Hotels/Application/Queries/GetRoomType/GetRoomTypeQueryHandler';
import { SearchRoomTypesQueryHandler } from '@Contexts/Hotels/Application/Queries/SearchRoomTypes/SearchRoomTypesQueryHandler';
import {
  AddRoomTypeBodySchema,
  AddUnitsBodySchema,
  AddUnitsResultSchema,
  AllotRoomsBodySchema,
  AllotRoomsResultSchema,
  BlockUnitsBodySchema,
  BlockUnitsResultSchema,
  GetRoomTypeResSchema,
  IdResultSchema,
  LocateEstablishmentBodySchema,
  OpenEstablishmentBodySchema,
  SearchRoomTypesQuerySchema,
  SearchRoomTypesResSchema,
  SetRoomTypePriceBodySchema,
} from '@Contexts/Hotels/Presentation/API/REST/Routes/hotels.routes.schema';

import { ExposedOperation } from './exposure';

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
export type JsonSchema = Record<string, unknown>;

export interface Operation extends ExposedOperation {
  input: JsonSchema;
  /** The answer's schema, an object; absent where the route has none (the tool then answers unschematised JSON). */
  output?: JsonSchema;
  run(input: Record<string, unknown>, context: ExecutionContext, application: Application): Promise<IResult<unknown>>;
  /** The command the operation publishes, for the transport to ask who may reach it; queries have none. */
  command?(input: Record<string, unknown>): CommandEvent<unknown>;
}

type Answers = { 200?: JsonSchema } | JsonSchema;
/** The route's 200 answer, as a tool's output schema: an object as it is, a list under `items`. */
const answer = (schemas: Answers): JsonSchema => {
  const ok = ((schemas as { 200?: JsonSchema })[200] ?? schemas) as JsonSchema;
  return ok.type === 'array' ? { type: 'object', required: ['items'], properties: { items: ok } } : ok;
};
const listed = (data: unknown): unknown => (Array.isArray(data) ? { items: data } : data);
const withLanguage = (schema: JsonSchema): JsonSchema => ({
  ...schema,
  properties: {
    ...(schema.properties as Record<string, unknown>),
    language: { type: 'string', description: 'The language the texts are wanted in (an Accept-Language value)' },
  },
});
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
/** The route's body schema with the listing's id in front, as a tool's input: the route names the listing in its path. */
const underListing = (schema: JsonSchema): JsonSchema => ({
  type: 'object',
  required: ['listingId', ...((schema as { required?: string[] }).required ?? [])],
  properties: { listingId: { type: 'string' }, ...(schema.properties as Record<string, unknown>) },
});
/** The route's body schema with the ids its path names in front, as a tool's input: a route names them in its path. */
const underPath = (ids: string[], schema: JsonSchema): JsonSchema => ({
  type: 'object',
  required: [...ids, ...((schema as { required?: string[] }).required ?? [])],
  properties: {
    ...Object.fromEntries(ids.map(id => [id, { type: 'string' }])),
    ...(schema.properties as Record<string, unknown>),
  },
});
const num = (value: unknown): number => value as number;
/**
 * A command published and waited for, as a route answered at once does (ADR 36): its result as the handler answered it, which the
 * route's result schema then projects; a refusal as the rule's failed Result; one not ended within the deadline as pending.
 */
async function outcomeOf(command: CommandEvent<unknown>, context: ExecutionContext): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(command, context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
    return Result.fail(new PendingOperation(operation.id));
  return Result.ok(operation.result.data);
}

export const operations: Operation[] = [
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
      const { listingId, checkIn, checkOut, guests, children, code } = input;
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
  // The photos of a listing, for the host's assistant (feature listing-photos, ADR 108): each published and waited for, as the quote
  // is, and the result answered as the operation's result, which the route's result schema projects.
  {
    name: 'AddListingPhotoFromUrl',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: underListing(AddListingPhotoFromUrlBodySchema as unknown as JsonSchema),
    output: AddListingPhotoResultSchema as unknown as JsonSchema,
    command: input =>
      AddListingPhotoFromUrlCommandEvent.set({ listingId: String(input.listingId), url: String(input.url) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'ReorderListingPhotos',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: underListing(ReorderListingPhotosBodySchema as unknown as JsonSchema),
    output: ListingPhotosResultSchema as unknown as JsonSchema,
    command: input =>
      ReorderListingPhotosCommandEvent.set({
        listingId: String(input.listingId),
        photoIds: input.photoIds as string[],
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'RemoveListingPhoto',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: {
      type: 'object',
      required: ['listingId', 'photoId'],
      properties: { listingId: { type: 'string' }, photoId: { type: 'string' } },
    },
    output: ListingPhotosResultSchema as unknown as JsonSchema,
    command: input =>
      RemoveListingPhotoCommandEvent.set({ listingId: String(input.listingId), photoId: String(input.photoId) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  // Hotels (the hotels storm): the traveller searches room types, by a city or an area of the map, reads one with the units it quotes,
  // and is allotted free units; the host opens an establishment, places it on the map, adds a type, its units in a batch, prices and
  // blocks them by the type. Each command is
  // published and waited for, and answers the operation's result, which the result schema projects.
  {
    name: 'SearchRoomTypes',
    kind: 'query',
    context: 'Hotels',
    anonymous: true,
    idempotent: true,
    input: SearchRoomTypesQuerySchema as unknown as JsonSchema,
    output: answer(SearchRoomTypesResSchema as unknown as Answers),
    // The guests are read as a number here, as the route's controller reads its query string.
    async run(input, context, application) {
      const { guests, ...rest } = input;
      const result = await application
        .getModule('Hotels')
        .getQuery(SearchRoomTypesQueryHandler)
        .handle({ ...rest, guests: guests === undefined ? undefined : Number(guests) }, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetRoomType',
    kind: 'query',
    context: 'Hotels',
    anonymous: true,
    idempotent: true,
    input: {
      type: 'object',
      required: ['establishmentId', 'roomTypeId'],
      properties: { establishmentId: { type: 'string' }, roomTypeId: { type: 'string' } },
    },
    output: answer(GetRoomTypeResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Hotels')
        .getQuery(GetRoomTypeQueryHandler)
        .handle({ establishmentId: String(input.establishmentId), roomTypeId: String(input.roomTypeId) }, context);
    },
  },
  {
    name: 'AllotRooms',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['roomTypeId'], AllotRoomsBodySchema as unknown as JsonSchema),
    output: AllotRoomsResultSchema as unknown as JsonSchema,
    command: input =>
      AllotRoomsCommandEvent.set({
        roomTypeId: String(input.roomTypeId),
        rooms: num(input.rooms),
        from: String(input.from),
        to: String(input.to),
        guests: num(input.guests),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'OpenEstablishment',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: OpenEstablishmentBodySchema as unknown as JsonSchema,
    output: IdResultSchema as unknown as JsonSchema,
    command: input => OpenEstablishmentCommandEvent.set(input as unknown as OpenEstablishmentCommandEvent['payload']),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'LocateEstablishment',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId'], LocateEstablishmentBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      LocateEstablishmentCommandEvent.set({
        establishmentId: String(input.establishmentId),
        latitude: num(input.latitude),
        longitude: num(input.longitude),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'AddRoomType',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId'], AddRoomTypeBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      AddRoomTypeCommandEvent.set({
        establishmentId: String(input.establishmentId),
        name: String(input.name),
        description: String(input.description),
        capacity: num(input.capacity),
        nightlyPrice: num(input.nightlyPrice),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'AddUnits',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId', 'roomTypeId'], AddUnitsBodySchema as unknown as JsonSchema),
    output: AddUnitsResultSchema as unknown as JsonSchema,
    command: input =>
      AddUnitsCommandEvent.set({
        establishmentId: String(input.establishmentId),
        roomTypeId: String(input.roomTypeId),
        count: num(input.count),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'SetRoomTypePrice',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId', 'roomTypeId'], SetRoomTypePriceBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      SetRoomTypePriceCommandEvent.set({
        establishmentId: String(input.establishmentId),
        roomTypeId: String(input.roomTypeId),
        nightlyPrice: num(input.nightlyPrice),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'BlockUnits',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId', 'roomTypeId'], BlockUnitsBodySchema as unknown as JsonSchema),
    output: BlockUnitsResultSchema as unknown as JsonSchema,
    command: input =>
      BlockUnitsCommandEvent.set({
        establishmentId: String(input.establishmentId),
        roomTypeId: String(input.roomTypeId),
        count: num(input.count),
        from: String(input.from),
        to: String(input.to),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
];

/** The quote's command payload, as the route's body schema describes it (checked by the tool's input schema before it is built). */
type QuoteStayPayload = {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children?: number;
  code?: string;
};

/** An operation still pending past the deadline: the tool answers its id, to be followed with `get_operation` later. */
export class PendingOperation extends Error {
  readonly type = 'OperationPending';
  constructor(readonly operationId: string) {
    super(`The operation ${operationId} has not ended yet; read it later by its id`);
  }
}
