import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, NotAllowedException, NotFoundException, UnknownException } from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import { PayBookingCommandEvent, PayBookingCommandHandler } from '@Contexts/Payments/Application/Commands';
import { BookingAlreadyPaid, BookingLapsed } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** A booking's payment, paid by its traveller at the provider: asked for at once, and answered with the provider's payment. */
export class PaymentController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async pay(req: FastifyRequest, reply: FastifyReply) {
    const { id } = req.params as { id: string };
    const result = await answerAtOnce(
      this.#module.getCommand(PayBookingCommandHandler),
      PayBookingCommandEvent.set({ id }),
      req.executionContext,
    );
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof BookingAlreadyPaid || error instanceof BookingLapsed) reply.code(409);
    else if (error instanceof PaymentProviderUnavailable) reply.code(503);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(409);

    return { message: error.message };
  }
}
