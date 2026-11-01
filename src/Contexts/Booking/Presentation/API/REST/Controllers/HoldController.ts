import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import {
  ConcurrencyConflictException,
  Exception,
  NotAllowedException,
  NotFoundException,
  UnknownException,
} from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import {
  HoldNightsCommandEvent,
  HoldNightsCommandHandler,
  ReleaseHoldCommandEvent,
  ReleaseHoldCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import { GetMyHoldsQueryHandler } from '@Contexts/Booking/Application/Queries';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { HoldLimitReached, HoldNotRunning } from '@Contexts/Booking/Domain/Hold/HoldExceptions';

/** The body of a hold: the stay to hold, and how many guests it is for. */
export interface HoldBody {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

/**
 * The traveller's holds. A hold answers at once with its id, or with the refusal, named, in the body. Only the traveller
 * who made a hold releases it, and another traveller finds no such hold; a traveller lists the holds they have running.
 */
export class HoldController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async hold(req: FastifyRequest<{ Body: HoldBody }>, reply: FastifyReply) {
    const { listingId, checkIn, checkOut, guests } = req.body;
    const result = await answerAtOnce(
      this.#module.getCommand(HoldNightsCommandHandler),
      HoldNightsCommandEvent.set({ listingId, checkIn, checkOut, guests }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(201);
    return result.data;
  }

  async release(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(ReleaseHoldCommandHandler),
      ReleaseHoldCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(204);
    return undefined;
  }

  async getMyHolds(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyHoldsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return this.refuseQuery(reply, result.error);
    return result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotATraveller) reply.code(403);
    else if (
      error instanceof HoldLimitReached ||
      error instanceof HoldNotRunning ||
      error instanceof ConcurrencyConflictException
    ) {
      reply.code(409);
    } else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }

  private refuseQuery(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(400);

    return { message: error.message };
  }
}
