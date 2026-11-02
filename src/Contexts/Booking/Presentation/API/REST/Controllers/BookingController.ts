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
  AcceptBookingRequestCommandEvent,
  AcceptBookingRequestCommandHandler,
  BookStayCommandEvent,
  BookStayCommandHandler,
  DeclineBookingRequestCommandEvent,
  DeclineBookingRequestCommandHandler,
  CancelBookingCommandEvent,
  CancelBookingCommandHandler,
  ChangeBookingDatesCommandEvent,
  ChangeBookingDatesCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import {
  GetBookingConditionsQuery,
  GetBookingConditionsQueryHandler,
  GetBookingHistoryQuery,
  GetBookingHistoryQueryHandler,
  GetBookingQuery,
  GetBookingQueryHandler,
  GetListingBookingsQuery,
  GetListingBookingsQueryHandler,
  GetMyBookingsQueryHandler,
} from '@Contexts/Booking/Application/Queries';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { NotTheHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';
import {
  BookingNotCancellable,
  BookingNotChangeable,
  BookingPaymentStarted,
  NotTheTraveller,
  RequestExpired,
  RequestNotWaiting,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';

/** The body of a booking request: the quote it is made from. */
export interface BookBody {
  quoteId: string;
}

/** The body of a change of dates: the new check-in and check-out days, as YYYY-MM-DD. */
export interface ChangeDatesBody {
  checkIn: string;
  checkOut: string;
}

/**
 * The bookings' requests. A booking answers at once with its id, or with the refusal, named, in the body. A repeated
 * Idempotency-Key of the same traveller answers the booking it made. The traveller who made a booking and the host of
 * its listing read it, its history and its conditions; a traveller reads their own, a host a listing's. Only the host accepts or declines
 * a request; the traveller who made a booking or its host cancels it.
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

  async accept(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(AcceptBookingRequestCommandHandler),
      AcceptBookingRequestCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async decline(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(DeclineBookingRequestCommandHandler),
      DeclineBookingRequestCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async cancel(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(CancelBookingCommandHandler),
      CancelBookingCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async changeDates(req: FastifyRequest<{ Params: { id: string }; Body: ChangeDatesBody }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(ChangeBookingDatesCommandHandler),
      ChangeBookingDatesCommandEvent.set({ id: req.params.id, checkIn: req.body.checkIn, checkOut: req.body.checkOut }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async getBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetBookingQueryHandler)
      .handle({ id: req.params.id } satisfies GetBookingQuery, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  async getBookingHistory(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetBookingHistoryQueryHandler)
      .handle({ id: req.params.id } satisfies GetBookingHistoryQuery, req.executionContext);
    return result.isFailure() ? this.refuseQuery(reply, result.error) : result.data;
  }

  async getBookingConditions(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetBookingConditionsQueryHandler)
      .handle({ id: req.params.id } satisfies GetBookingConditionsQuery, req.executionContext);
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

  private answerNoContent(reply: FastifyReply, result: IResult<unknown>) {
    if (result.isFailure()) return this.refuse(reply, result.error);
    reply.code(204);
    return undefined;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotATraveller || error instanceof NotTheHost || error instanceof NotTheTraveller) {
      reply.code(403);
    } else if (
      error instanceof RequestExpired ||
      error instanceof RequestNotWaiting ||
      error instanceof BookingNotCancellable ||
      error instanceof BookingNotChangeable ||
      error instanceof BookingPaymentStarted ||
      error instanceof ConcurrencyConflictException
    ) {
      reply.code(409);
    } else if (error instanceof UnknownException) reply.code(500);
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
