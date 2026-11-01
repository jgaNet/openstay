import { FastifyReply, FastifyRequest } from 'fastify';

import { Exception, NotAllowedException, NotFoundException } from '@Architecture/Domain';
import { Module } from '@Architecture/Application';

import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries';

type QuoteBody = { listingId: string; checkIn: string; checkOut: string; guests: number };

export class FastifyQuoteController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** `202 { operationId }`: the outcome, and `{ id }` of the new quote as its result, are read at the operation. */
  async quoteStay(req: FastifyRequest<{ Body: QuoteBody }>, reply: FastifyReply) {
    const { listingId, checkIn, checkOut, guests } = req.body;
    const command = QuoteStayCommandEvent.set({ listingId, checkIn, checkOut, guests });
    const operation = req.executionContext.eventBus.publish(command, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  /** `200` the quote, to the traveller who asked for it; `404` to anyone else; `401` without a sign-in. */
  async getQuote(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetQuoteQueryHandler).handle(req.params, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    reply.code(error instanceof NotFoundException ? 404 : error instanceof NotAllowedException ? 401 : 400);
    return { message: error.message, type: error.type };
  }
}
