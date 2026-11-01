import { FastifyReply, FastifyRequest } from 'fastify';

import { Exception, IResult, NotAllowedException, NotFoundException } from '@Architecture/Domain';
import { Module } from '@Architecture/Application';

import {
  AcceptBookingRequestCommandEvent,
  BookStayCommandEvent,
  CancelBookingCommandEvent,
  DeclineBookingRequestCommandEvent,
} from '@Contexts/Booking/Application/Commands';
import {
  GetBookingHistoryQueryHandler,
  GetBookingQueryHandler,
  GetListingBookingsQueryHandler,
  GetMyBookingsQueryHandler,
} from '@Contexts/Booking/Application/Queries';

export class FastifyBookingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /**
   * `202 { operationId }`: the outcome, and `{ id }` of the booking as its result, are read at the
   * operation. An `Idempotency-Key` this traveller already booked with answers that booking's id.
   */
  async bookStay(req: FastifyRequest<{ Body: { quoteId: string } }>, reply: FastifyReply) {
    const header = req.headers['idempotency-key'];
    const idempotencyKey = (Array.isArray(header) ? header[0] : header) || undefined;
    const command = BookStayCommandEvent.set({ quoteId: req.body.quoteId, idempotencyKey });
    const operation = req.executionContext.eventBus.publish(command, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  /** `202 { operationId }`: the host accepts a request; a refusal is the operation's ERROR, named by its rule. */
  async acceptRequest(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const command = AcceptBookingRequestCommandEvent.set({ bookingId: req.params.id });
    const operation = req.executionContext.eventBus.publish(command, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  /** `202 { operationId }`: the host declines a request; a refusal is the operation's ERROR, named by its rule. */
  async declineRequest(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const command = DeclineBookingRequestCommandEvent.set({ bookingId: req.params.id });
    const operation = req.executionContext.eventBus.publish(command, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  /**
   * `202 { operationId }`: its traveller or its host cancels a confirmed booking; a refusal is the
   * operation's ERROR, named by its rule.
   */
  async cancelBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const command = CancelBookingCommandEvent.set({ bookingId: req.params.id });
    const operation = req.executionContext.eventBus.publish(command, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  /** `200` the booking, to its traveller and its host; `404` to anyone else; `401` without a sign-in. */
  async getBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetBookingQueryHandler).handle(req.params, req.executionContext);
    return this.answer(reply, result);
  }

  /** `200` the booking's changes of state, the oldest first, to its traveller and its host; `404` to anyone else. */
  async getBookingHistory(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetBookingHistoryQueryHandler).handle(req.params, req.executionContext);
    return this.answer(reply, result);
  }

  /** `200` the caller's bookings, the most recently made first. */
  async getMyBookings(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyBookingsQueryHandler).handle({}, req.executionContext);
    return this.answer(reply, result);
  }

  /** `200` the listing's bookings, to its host, the most recently made first; `404` to anyone else. */
  async getListingBookings(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingBookingsQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    return this.answer(reply, result);
  }

  private answer<T>(reply: FastifyReply, result: IResult<T>) {
    if (result.isSuccess()) return result.data;
    const error: Exception = result.error;
    reply.code(error instanceof NotFoundException ? 404 : error instanceof NotAllowedException ? 401 : 400);
    return { message: error.message, type: error.type };
  }
}
