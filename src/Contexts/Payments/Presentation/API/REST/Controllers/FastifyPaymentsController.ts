import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotFoundException } from '@Architecture/Domain';

import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { ApplyPaymentEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandEvent';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';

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

  async webhook(
    req: FastifyRequest<{ Body: { id: string; type: string; created: number; data: Record<string, unknown> } }>,
    reply: FastifyReply,
  ) {
    const { id, type, created, data } = req.body;
    const payload = { id, type, created, data };
    // The provider's payment words and its account words are applied by the commands that own them; the route is the same.
    const event =
      type.startsWith('payment.') || type.startsWith('refund.')
        ? ApplyPaymentEventCommandEvent.set(payload)
        : ApplyProviderEventEventCommandEvent.set(payload);
    return this.accept(reply, event, req);
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
