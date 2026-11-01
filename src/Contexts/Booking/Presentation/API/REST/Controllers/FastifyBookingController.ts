import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotAllowedException, NotFoundException } from '@Architecture/Domain';

import { AcceptBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandEvent';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';
import { ChangeBookingDatesCommandEvent } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandEvent';
import { DeclineBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandEvent';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetBookingConditionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingConditions/GetBookingConditionsQueryHandler';
import { GetBookingHistoryQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingHistory/GetBookingHistoryQueryHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';

type IdParams = { Params: { id: string } };
type BookBody = { Body: { quoteId: string } };
type ChangeDatesBody = IdParams & { Body: { checkIn: string; checkOut: string } };

/**
 * The bookings' HTTP face: booking is a command answered 202 with its operation id (the booking's id is its result); the
 * reads are queries, answered at once, to whoever may see the booking or the listing's bookings (ADR 7).
 */
export class FastifyBookingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async book(req: FastifyRequest<BookBody>, reply: FastifyReply) {
    const key = req.headers['idempotency-key'];
    const idempotencyKey = typeof key === 'string' && key !== '' ? key : null;
    return this.accept(reply, BookStayCommandEvent.set({ quoteId: req.body.quoteId, idempotencyKey }), req);
  }

  /** The host accepts a request: a command answered 202; the booking's status is read at GET /v1/bookings/:id (ADR 8). */
  async acceptRequest(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, AcceptBookingRequestCommandEvent.set({ bookingId: req.params.id }), req);
  }

  /** The host declines a request: a command answered 202, as acceptance is (ADR 8). */
  async declineRequest(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, DeclineBookingRequestCommandEvent.set({ bookingId: req.params.id }), req);
  }

  /** The traveller or the host cancels a confirmed booking: a command answered 202; the refund is read at GET /v1/bookings/:id (ADR 9). */
  async cancel(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, CancelBookingCommandEvent.set({ bookingId: req.params.id }), req);
  }

  /** The traveller moves a confirmed booking to new dates: a command answered 202; the new stay is read at GET /v1/bookings/:id (ADR 23). */
  async changeDates(req: FastifyRequest<ChangeDatesBody>, reply: FastifyReply) {
    const { id } = req.params;
    const { checkIn, checkOut } = req.body;
    return this.accept(reply, ChangeBookingDatesCommandEvent.set({ bookingId: id, checkIn, checkOut }), req);
  }

  async getBooking(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetBookingQueryHandler).handle(req.params.id, req.executionContext);
    return this.answer(reply, result);
  }

  /** The booking's changes of state, oldest first, to its traveller and its host (ADR 10). */
  async getHistory(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetBookingHistoryQueryHandler)
      .handle(req.params.id, req.executionContext);
    return this.answer(reply, result);
  }

  /** Every version of the conditions the booking was under, oldest first, to its traveller, its host and a member (ADR 29). */
  async getConditions(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetBookingConditionsQueryHandler)
      .handle(req.params.id, req.executionContext);
    return this.answer(reply, result);
  }

  async listMine(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyBookingsQueryHandler).handle(undefined, req.executionContext);
    return this.answer(reply, result);
  }

  async listOfListing(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingBookingsQueryHandler)
      .handle(req.params.id, req.executionContext);
    return this.answer(reply, result);
  }

  private answer<T>(reply: FastifyReply, result: { isFailure(): boolean; data?: T; error?: unknown }) {
    if (result.isFailure()) {
      const error = result.error as { message: string };
      const code =
        result.error instanceof NotAllowedException ? 401 : result.error instanceof NotFoundException ? 404 : 400;
      return reply.code(code).send({ message: error.message });
    }
    return result.data;
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
