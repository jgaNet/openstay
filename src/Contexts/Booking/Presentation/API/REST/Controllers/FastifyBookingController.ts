import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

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

export class FastifyBookingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /**
   * Accepted at once; the booking's id is the operation's result. The `Idempotency-Key` header, when sent, goes with
   * the command as it came: whether it is a key is the domain's to say. A caller nobody signed in is a 401.
   */
  async book(req: FastifyRequest<{ Body: { quoteId: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const key = req.headers['idempotency-key'];
    const operation = req.executionContext.eventBus.publish(
      BookStayCommandEvent.set({ quoteId: req.body.quoteId, idempotencyKey: Array.isArray(key) ? key.join(',') : key }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the host of the listing is checked by the domain when the operation runs. */
  async accept(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      AcceptBookingRequestCommandEvent.set({ bookingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the host of the listing is checked by the domain when the operation runs. */
  async decline(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      DeclineBookingRequestCommandEvent.set({ bookingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the traveller who made the booking or the host of its listing is checked by the domain when the operation runs. */
  async cancel(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      CancelBookingCommandEvent.set({ bookingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the traveller who made the booking is checked by the domain, and the new stay is priced and given there. */
  async changeDates(
    req: FastifyRequest<{ Params: { id: string }; Body: { checkIn: string; checkOut: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      ChangeBookingDatesCommandEvent.set({
        bookingId: req.params.id,
        checkIn: req.body.checkIn,
        checkOut: req.body.checkOut,
      }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** The traveller who made the booking and its listing's host read it; to anyone else it is a 404. */
  async getBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** The traveller who made the booking and its listing's host read its history, oldest first; to anyone else it is a 404. */
  async getHistory(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingHistoryQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** The traveller who made the booking, its listing's host and the members of its organisation read every version of its conditions; to anyone else it is a 404. */
  async getConditions(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingConditionsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  async mine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyBookingsQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  async ofListing(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetListingBookingsQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    }
    return result.data;
  }
}
