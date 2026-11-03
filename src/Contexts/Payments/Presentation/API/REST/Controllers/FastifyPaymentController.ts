import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';
import { FastifyReply, FastifyRequest } from 'fastify';

import { GetBookingRefundsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingRefunds/GetBookingRefundsQueryHandler';
import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';

/** The traveller's payment and the host's refunds over HTTP: asked for at once and followed at their operation (ADR 32, ADR 36). */
export class FastifyPaymentController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /**
   * Accepted at once; the provider's payment id and the page to pay on are the operation's result. The traveller who made the
   * booking is checked by the domain when the operation runs; a caller nobody signed in is a 401.
   */
  async pay(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      PayBookingCommandEvent.set({ bookingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /**
   * Accepted at once. Whether the caller may declare the booking paid is the domain's to decide when the operation runs (ADR 40).
   */
  async declarePaid(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      DeclarePaidDirectlyCommandEvent.set({ bookingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /**
   * Accepted at once; the refund's id is the operation's result. Whether the caller may refund the booking, and whether the refunds
   * would be more than was paid, are the domain's to decide when the operation runs (ADR 36).
   */
  async refund(
    req: FastifyRequest<{ Params: { id: string }; Body: { amount: number; reason: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      RefundBookingCommandEvent.set({
        bookingId: req.params.id,
        amount: req.body.amount,
        reason: req.body.reason,
      }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** The booking's refunds, oldest first, for the traveller, the host and a member of the listing's organisation (ADR 36). */
  async refunds(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingRefundsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A refused read is 404 for a booking the caller may not read, as Booking answers it; any other refusal is a 400. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotFound' ? 404 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
