import { IResult, Result } from '@Architecture/Domain';
import { Application, ExecutionContext } from '@Architecture/Application';

import { OpenHostPageCommandEvent } from '@Contexts/Listings/Application/Commands/OpenHostPage/OpenHostPageCommandEvent';
import { PickHostPageListingsCommandEvent } from '@Contexts/Listings/Application/Commands/PickHostPageListings/PickHostPageListingsCommandEvent';
import { RenameHostPageCommandEvent } from '@Contexts/Listings/Application/Commands/RenameHostPage/RenameHostPageCommandEvent';
import { GetHostPageQueryHandler } from '@Contexts/Listings/Application/Queries/GetHostPage/GetHostPageQueryHandler';
import { GetMyHostPagesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyHostPages/GetMyHostPagesQueryHandler';
import { GetBookingSourcesQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingSources/GetBookingSourcesQueryHandler';
import {
  BookingSourcesQuerySchema,
  GetBookingSourcesResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/hosts.routes.schema';
import {
  GetHostPageResSchema,
  GetMyHostPagesResSchema,
  MyHostPageSchema,
  OpenHostPageBodySchema,
  OpenHostPageResultSchema,
  PickHostPageListingsBodySchema,
  RenameHostPageBodySchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/host-pages.routes.schema';

import { answer, listed, Operation, outcomeOf, underPath, type Answers, type JsonSchema } from './table';

/**
 * The direct channel (the direct-channel storm) on the MCP channel: a host's page, opened, renamed and given its listings by the
 * host, with no approval — none engages money or a booking — and read by anyone by its name, a change answering the page as its
 * owner reads it afterwards; and where the host's bookings came from, read as the host's bookings are.
 */
const readMyPage = async (
  pageId: string,
  context: ExecutionContext,
  application: Application,
): Promise<IResult<unknown>> => {
  const pages = await application.getModule('Listings').getQuery(GetMyHostPagesQueryHandler).handle(undefined, context);
  if (pages.isFailure()) return pages;
  return Result.ok(pages.data.find(page => page.id === pageId) ?? null);
};

export const directChannelOperations: Operation[] = [
  {
    name: 'OpenHostPage',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: OpenHostPageBodySchema as unknown as JsonSchema,
    output: OpenHostPageResultSchema as unknown as JsonSchema,
    command: input =>
      OpenHostPageCommandEvent.set({
        name: input.name as string,
        ...(typeof input.organisationId === 'string' ? { organisationId: input.organisationId } : {}),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'RenameHostPage',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: underPath(['pageId'], RenameHostPageBodySchema as unknown as JsonSchema),
    output: MyHostPageSchema as unknown as JsonSchema,
    command: input => RenameHostPageCommandEvent.set({ pageId: String(input.pageId), name: input.name as string }),
    async run(input, context, application) {
      const done = await outcomeOf(this.command!(input), context);
      return done.isFailure() ? done : readMyPage(String(input.pageId), context, application);
    },
  },
  {
    name: 'PickHostPageListings',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: underPath(['pageId'], PickHostPageListingsBodySchema as unknown as JsonSchema),
    output: MyHostPageSchema as unknown as JsonSchema,
    command: input =>
      PickHostPageListingsCommandEvent.set({
        pageId: String(input.pageId),
        listingIds: (input.listingIds as unknown[]).map(String),
      }),
    async run(input, context, application) {
      const done = await outcomeOf(this.command!(input), context);
      return done.isFailure() ? done : readMyPage(String(input.pageId), context, application);
    },
  },
  {
    name: 'GetHostPage',
    kind: 'query',
    context: 'Listings',
    anonymous: true,
    idempotent: true,
    input: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
    output: answer(GetHostPageResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Listings')
        .getQuery(GetHostPageQueryHandler)
        .handle({ name: String(input.name) }, context);
    },
  },
  {
    name: 'GetMyHostPages',
    kind: 'query',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(GetMyHostPagesResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application
        .getModule('Listings')
        .getQuery(GetMyHostPagesQueryHandler)
        .handle(undefined, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetBookingSources',
    kind: 'query',
    context: 'Booking',
    anonymous: false,
    idempotent: true,
    input: BookingSourcesQuerySchema as unknown as JsonSchema,
    output: answer(GetBookingSourcesResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Booking')
        .getQuery(GetBookingSourcesQueryHandler)
        .handle({ year: String(input.year) }, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
];
