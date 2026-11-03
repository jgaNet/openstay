import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotAllowedException, NotFoundException } from '@Architecture/Domain';

import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { GetMyQuotesQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyQuotes/GetMyQuotesQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';

type IdParams = { Params: { id: string } };
type QuoteBody = {
  Body: { listingId: string; checkIn: string; checkOut: string; guests: number; code?: string | null };
};

/**
 * The quotes' HTTP face: asking for a quote is a command answered 202 with its operation id (the quote's id is its
 * result); reading one is a query, answered at once, to the traveller who asked for it.
 */
export class FastifyQuoteController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async quote(req: FastifyRequest<QuoteBody>, reply: FastifyReply) {
    const { listingId, checkIn, checkOut, guests, code } = req.body;
    return this.accept(
      reply,
      QuoteStayCommandEvent.set({ listingId, checkIn, checkOut, guests, code: code ?? null }),
      req,
    );
  }

  async get(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetQuoteQueryHandler).handle(req.params.id, req.executionContext);

    if (result.isFailure()) {
      const code =
        result.error instanceof NotAllowedException ? 401 : result.error instanceof NotFoundException ? 404 : 400;
      return reply.code(code).send({ message: result.error.message });
    }
    return result.data;
  }

  /** The signed-in traveller's own quotes, the most recently given first, each with whether it is still valid (ADR 29). */
  async listMyQuotes(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyQuotesQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) {
      const code = result.error instanceof NotAllowedException ? 401 : 400;
      return reply.code(code).send({ message: result.error.message });
    }
    return result.data;
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
