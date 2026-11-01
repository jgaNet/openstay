import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, NotAllowedException, NotFoundException, UnknownException } from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import { BookStayCommandEvent, BookStayCommandHandler } from '@Contexts/Booking/Application/Commands';
import {
  GetBookingQuery,
  GetBookingQueryHandler,
  GetListingBookingsQuery,
  GetListingBookingsQueryHandler,
  GetMyBookingsQueryHandler,
} from '@Contexts/Booking/Application/Queries';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { NotTheHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';

/** The body of a booking request: the quote it is made from. */
export interface BookBody {
  quoteId: string;
}

/**
 * The bookings' requests. A booking answers at once with its id, or with the refusal, named, in the body. A repeated
 * Idempotency-Key of the same traveller answers the booking it made. The traveller who made a booking and the host of
 * its listing read it; a traveller reads their own, a host a listing's.
 */
export class BookingController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async book(req: FastifyRequest<{ Body: BookBody; Headers: { 'idempotency-key'?: string } }>, reply: FastifyReply) {
    const key = req.headers['idempotency-key'];
    const result = await answerAtOnce(
      this.#module.getCommand(BookStayCommandHandler),
      BookStayCommandEvent.set({
        quoteId: req.body.quoteId,
        idempotencyKey: typeof key === 'string' ? key : undefined,
      }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(201);
    return result.data;
  }

  async getBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetBookingQueryHandler)
      .handle({ id: req.params.id } satisfies GetBookingQuery, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  async getMyBookings(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyBookingsQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  async getListingBookings(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingBookingsQueryHandler)
      .handle({ listingId: req.params.id } satisfies GetListingBookingsQuery, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotATraveller) reply.code(403);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }

  private refuseQuery(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotTheHost) reply.code(403);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(400);

    return { message: error.message };
  }
}
