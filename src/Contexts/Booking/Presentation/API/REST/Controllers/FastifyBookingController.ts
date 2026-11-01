import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotAllowedException, NotFoundException } from '@Architecture/Domain';

import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';

type IdParams = { Params: { id: string } };
type BookBody = { Body: { quoteId: string } };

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

  async getBooking(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetBookingQueryHandler).handle(req.params.id, req.executionContext);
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
