import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, NotAllowedException, NotFoundException, UnknownException } from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import {
  DeclarePaidDirectlyCommandEvent,
  DeclarePaidDirectlyCommandHandler,
  PayBookingCommandEvent,
  PayBookingCommandHandler,
  RefundBookingCommandEvent,
  RefundBookingCommandHandler,
} from '@Contexts/Payments/Application/Commands';
import { GetBookingRefundsQueryHandler } from '@Contexts/Payments/Application/Queries';
import {
  BookingAlreadyPaid,
  BookingLapsed,
  NotTheHostOfBooking,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** A booking's payment, paid by its traveller at the provider, and the refunds of a booking: made by its host, and read by those who read it. */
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

  /**
   * A host, or a manager of the listing's organisation, declares the booking's payment paid directly: nothing is answered but the
   * outcome, as for the host's other commands (docs/adr/0038-direct-payment-declared-by-the-host.md).
   */
  async declarePaid(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(DeclarePaidDirectlyCommandHandler),
      DeclarePaidDirectlyCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(204);
    return undefined;
  }

  /** A host, or a manager of the listing's organisation, refunds the booking: the refund's id is answered at once. */
  async refund(
    req: FastifyRequest<{ Params: { id: string }; Body: { amount: number; reason: string } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(RefundBookingCommandHandler),
      RefundBookingCommandEvent.set({ id: req.params.id, amount: req.body.amount, reason: req.body.reason }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(201);
    return result.data;
  }

  /** The refunds of the booking, oldest first, read by its traveller and by those who act for its listing. */
  async refunds(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetBookingRefundsQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotTheHostOfBooking) reply.code(403);
    else if (error instanceof BookingAlreadyPaid || error instanceof BookingLapsed) reply.code(409);
    else if (error instanceof PaymentProviderUnavailable) reply.code(503);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(409);

    return { message: error.message };
  }
}
