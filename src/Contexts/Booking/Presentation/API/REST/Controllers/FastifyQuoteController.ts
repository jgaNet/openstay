import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { GetMyQuotesQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyQuotes/GetMyQuotesQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import { GetStayPriceQueryHandler } from '@Contexts/Booking/Application/Queries/GetStayPrice/GetStayPriceQueryHandler';

type QuoteBody = {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children?: number;
  sleepers?: number;
  code?: string;
};

export class FastifyQuoteController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the quote's id is the operation's result. A caller nobody signed in is a 401. */
  async askForQuote(req: FastifyRequest<{ Body: QuoteBody }>, reply: FastifyReply) {
    return reply.acceptCommand(QuoteStayCommandEvent.set(req.body));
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
      currency: quote.currency,
      validUntil: quote.validUntil,
      valid: quote.valid,
    }));
  }

  /**
   * A caller nobody signed in is a 401; a quote its caller did not ask for is a 404, the same as one that is not there; a `display` that is
   * not one of the four currencies is a 400. The answer leaves out the traveller, and gains `indicative` when a display currency is asked (feature 88).
   */
  /**
   * What a stay would cost, for anyone (ADR 102): the query string is text, read by the domain, except the counts, read as
   * numbers here as the search does. An unknown listing is a 404; a stay the listing refuses is a 400 that names the rule.
   */
  async price(
    req: FastifyRequest<{
      Params: { id: string };
      Querystring: {
        checkIn?: string;
        checkOut?: string;
        guests?: string;
        children?: string;
        sleepers?: string;
        code?: string;
      };
    }>,
    reply: FastifyReply,
  ) {
    const { checkIn, checkOut, guests, children, sleepers, code } = req.query;
    const result = await this.#module.getQuery(GetStayPriceQueryHandler).handle(
      {
        listingId: req.params.id,
        checkIn,
        checkOut,
        guests: guests === undefined ? undefined : Number(guests),
        children: children === undefined ? undefined : Number(children),
        sleepers: sleepers === undefined ? undefined : Number(sleepers),
        code,
      },
      req.executionContext,
    );
    if (result.isFailure()) {
      const code = result.error.type === 'NotFound' ? 404 : 400;
      return reply.code(code).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  async getQuote(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { display?: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetQuoteQueryHandler)
      .handle({ quoteId: req.params.id, display: req.query.display }, req.executionContext);

    if (result.isFailure()) {
      const code = result.error.type === 'NotFound' ? 404 : result.error.type === 'InvalidCurrency' ? 400 : 403;
      return reply.code(code).send({ message: result.error.message });
    }

    const quote = result.data;
    return {
      id: quote.id,
      listingId: quote.listingId,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      guests: quote.guests,
      children: quote.children,
      nights: quote.nights,
      lines: quote.lines,
      nightlyPrices: quote.nightlyPrices,
      total: quote.total,
      currency: quote.currency,
      cancellationPolicy: quote.cancellationPolicy,
      houseRules: quote.houseRules,
      validUntil: quote.validUntil,
      code: quote.code,
      digest: quote.digest,
      ...(quote.indicative ? { indicative: quote.indicative } : {}),
    };
  }
}
