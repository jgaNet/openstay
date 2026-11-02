import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, NotAllowedException, NotFoundException, UnknownException } from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import { GetMyQuotesQueryHandler, GetQuoteQuery, GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries';
import { QuoteStayCommandEvent, QuoteStayCommandHandler } from '@Contexts/Booking/Application/Commands';
import { NotATraveller, QuoteOwnListing } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/** The body of a quote request, as the request sent it: whether each value is allowed is the domain's to say. */
export interface QuoteBody {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  code?: string;
}

/**
 * The quote's requests. Asking for a quote answers at once with its id, or with the refusal, named, in the body.
 * A quote is read by the traveller it was given to, and by nobody else; a traveller lists their own quotes.
 */
export class QuoteController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async quote(req: FastifyRequest<{ Body: QuoteBody }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(QuoteStayCommandHandler),
      QuoteStayCommandEvent.set({
        listingId: req.body.listingId,
        checkIn: req.body.checkIn,
        checkOut: req.body.checkOut,
        guests: req.body.guests,
        code: req.body.code,
      }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(201);
    return result.data;
  }

  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetQuoteQueryHandler)
      .handle({ id: req.params.id } satisfies GetQuoteQuery, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  async getMine(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyQuotesQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotATraveller || error instanceof QuoteOwnListing) reply.code(403);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }

  private refuseQuery(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(400);

    return { message: error.message };
  }
}
