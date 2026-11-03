import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { GetMyQuotesQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyQuotes/GetMyQuotesQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';

type QuoteBody = { listingId: string; checkIn: string; checkOut: string; guests: number; code?: string };

export class FastifyQuoteController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the quote's id is the operation's result. A caller nobody signed in is a 401. */
  async askForQuote(req: FastifyRequest<{ Body: QuoteBody }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(QuoteStayCommandEvent.set(req.body), req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  /** The caller's quotes, the most recently given first, each with whether it is still valid; a caller nobody signed in is a 401. */
  async listMine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyQuotesQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });

    return result.data.map(quote => ({
      id: quote.id,
      listingId: quote.listingId,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      guests: quote.guests,
      total: quote.total,
      validUntil: quote.validUntil,
      valid: quote.valid,
    }));
  }

  /** A caller nobody signed in is a 401; a quote its caller did not ask for is a 404, the same as one that is not there. The answer leaves out the traveller. */
  async getQuote(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetQuoteQueryHandler)
      .handle({ quoteId: req.params.id }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });

    const quote = result.data;
    return {
      id: quote.id,
      listingId: quote.listingId,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      guests: quote.guests,
      nights: quote.nights,
      lines: quote.lines,
      nightlyPrices: quote.nightlyPrices,
      total: quote.total,
      cancellationPolicy: quote.cancellationPolicy,
      houseRules: quote.houseRules,
      validUntil: quote.validUntil,
      code: quote.code,
    };
  }
}
