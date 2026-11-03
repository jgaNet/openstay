import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotFoundException } from '@Architecture/Domain';

import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { ApplyPayoutEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventCommandEvent';
import { ApplyPaymentEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandEvent';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';
import { GetBookingRefundsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingRefunds/GetBookingRefundsQueryHandler';
import { GetMyPayoutsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyPayouts/GetMyPayoutsQueryHandler';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { GetMyStatementQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyStatement/GetMyStatementQueryHandler';

/** The payments' HTTP face: opening an account and the provider's webhooks are commands answered 202; reading is a query. */
export class FastifyPaymentsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async openPayoutAccount(req: FastifyRequest, reply: FastifyReply) {
    return this.accept(reply, OpenPayoutAccountCommandEvent.set(undefined), req);
  }

  /** A traveller pays what their booking owes: accepted, and the provider's payment is the operation's answer (ADR 32). */
  async payBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return this.accept(reply, PayBookingCommandEvent.set({ bookingId: req.params.id }), req);
  }

  /** A host declares a booking's total paid directly: accepted, and it reads `declared`, never verified (feature 36). */
  async declarePaidDirectly(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return this.accept(reply, DeclarePaidDirectlyCommandEvent.set({ bookingId: req.params.id }), req);
  }

  /** A host refunds part of a paid booking: accepted, and the refund's id is the operation's answer (ADR 36). */
  async refundBooking(
    req: FastifyRequest<{ Params: { id: string }; Body: { amount: number; reason: string } }>,
    reply: FastifyReply,
  ) {
    const { amount, reason } = req.body;
    return this.accept(reply, RefundBookingCommandEvent.set({ bookingId: req.params.id, amount, reason }), req);
  }

  /** A booking's refunds, for its traveller and for whoever may read its listing (ADR 36). */
  async bookingRefunds(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module
      .getQuery(GetBookingRefundsQueryHandler)
      .handle(req.params.id, req.executionContext);

    if (result.isFailure()) {
      return reply.code(result.error instanceof NotFoundException ? 404 : 401).send({ message: result.error.message });
    }
    return result.data;
  }

  async payoutAccount(req: FastifyRequest, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module.getQuery(GetPayoutAccountQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) {
      return reply.code(result.error instanceof NotFoundException ? 404 : 401).send({ message: result.error.message });
    }
    return result.data;
  }

  /** A host's own payouts, the most recent first (ADR 37). */
  async myPayouts(req: FastifyRequest, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module.getQuery(GetMyPayoutsQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) {
      return reply.code(401).send({ message: result.error.message });
    }
    return result.data;
  }

  /** A host's statement over a range of days, from `from` up to the day before `to` (feature 35). A range that is refused answers 400. */
  async statement(req: FastifyRequest<{ Querystring: { from: string; to: string } }>, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const { from, to } = req.query;
    const result = await this.#module.getQuery(GetMyStatementQueryHandler).handle({ from, to }, req.executionContext);

    if (result.isFailure()) {
      return reply.code(400).send({ message: result.error.message });
    }
    return result.data;
  }

  async webhook(
    req: FastifyRequest<{ Body: { id: string; type: string; created: number; data: Record<string, unknown> } }>,
    reply: FastifyReply,
  ) {
    const { id, type, created, data } = req.body;
    const payload = { id, type, created, data };
    // The provider's payment words, its payout words and its account words are applied by the commands that own them; the route is the same.
    if (type.startsWith('payment.') || type.startsWith('refund.')) {
      return this.accept(reply, ApplyPaymentEventCommandEvent.set(payload), req);
    }
    if (type.startsWith('payout.')) {
      return this.accept(reply, ApplyPayoutEventCommandEvent.set(payload), req);
    }
    return this.accept(reply, ApplyProviderEventEventCommandEvent.set(payload), req);
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
