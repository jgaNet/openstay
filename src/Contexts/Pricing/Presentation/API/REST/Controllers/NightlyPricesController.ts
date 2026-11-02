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

import { SetNightlyPricesCommandEvent, SetNightlyPricesCommandHandler } from '@Contexts/Pricing/Application/Commands';
import { ListingNotPriceable } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFeeExceptions';

/** The nightly prices of many nights of a listing: its host, or a manager of its organisation, sets them, all or nothing. */
export class NightlyPricesController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async setNightlyPrices(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { prices: { date: string; nightlyPrice: number }[] };
    }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetNightlyPricesCommandHandler),
      SetNightlyPricesCommandEvent.set({ id: req.params.id, prices: req.body.prices }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  private answerNoContent(reply: FastifyReply, result: IResult<unknown>) {
    if (result.isFailure()) return this.refuse(reply, result.error);
    reply.code(204);
    return undefined;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof ListingNotPriceable) reply.code(403);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof ConcurrencyConflictException) reply.code(409);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }
}
