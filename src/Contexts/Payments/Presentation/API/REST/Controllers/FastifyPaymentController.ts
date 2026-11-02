import { FastifyReply, FastifyRequest } from 'fastify';

import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';

/** The traveller's payment over HTTP: asked for at once and followed at its operation, where the provider's answer is (ADR 32). */
export class FastifyPaymentController {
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
}
