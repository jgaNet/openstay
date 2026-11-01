import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import {
  ConcurrencyConflictException,
  Exception,
  IResult,
  NotAllowedException,
  NotFoundException,
  UnknownException,
} from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import {
  BlockNightsCommandEvent,
  BlockNightsCommandHandler,
  BlockNightsInListingsCommandEvent,
  BlockNightsInListingsCommandHandler,
  UnblockNightsCommandEvent,
  UnblockNightsCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import { GetCalendarQuery, GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries';
import { NotTheHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';

/** The nights a host blocks or frees: each a day written as YYYY-MM-DD. */
export interface NightsBody {
  from: string;
  to: string;
}

/** The nights a host blocks in several of their listings at once: the listings, then the nights as above. */
export interface BulkNightsBody extends NightsBody {
  listingIds: string[];
}

/**
 * The calendar's requests. The commands answer at once: a refusal is the Result's error, mapped to its status
 * here, with its name in the body. A calendar is read by anyone who can see the listing; its nights are changed
 * by the listing's host only.
 */
export class CalendarController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async block(req: FastifyRequest<{ Params: { id: string }; Body: NightsBody }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(BlockNightsCommandHandler),
      BlockNightsCommandEvent.set({ listingId: req.params.id, from: req.body.from, to: req.body.to }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  /** A host blocks the same nights in several of their listings, all or nothing: any refusal changes none of them. */
  async blockListings(req: FastifyRequest<{ Body: BulkNightsBody }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(BlockNightsInListingsCommandHandler),
      BlockNightsInListingsCommandEvent.set({
        listingIds: req.body.listingIds,
        from: req.body.from,
        to: req.body.to,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async unblock(req: FastifyRequest<{ Params: { id: string }; Body: NightsBody }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(UnblockNightsCommandHandler),
      UnblockNightsCommandEvent.set({ listingId: req.params.id, from: req.body.from, to: req.body.to }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async calendar(
    req: FastifyRequest<{ Params: { id: string }; Querystring: Omit<GetCalendarQuery, 'listingId'> }>,
    reply: FastifyReply,
  ) {
    const result = await this.#module
      .getQuery(GetCalendarQueryHandler)
      .handle({ listingId: req.params.id, from: req.query.from, to: req.query.to }, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  private answerNoContent(reply: FastifyReply, result: IResult<unknown>) {
    if (result.isFailure()) return this.refuse(reply, result.error);
    reply.code(204);
    return undefined;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotTheHost) reply.code(403);
    else if (error instanceof ConcurrencyConflictException) reply.code(409);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }

  /** A calendar that is asked for with a range that makes no sense is a bad request, as a search is. */
  private refuseQuery(reply: FastifyReply, error: Exception) {
    if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(400);

    return { message: error.message };
  }
}
