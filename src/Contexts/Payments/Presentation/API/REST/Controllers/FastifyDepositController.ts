import { Module } from '@Architecture/Application';
import { FastifyReply, FastifyRequest } from 'fastify';

import { RetryDepositHoldCommandEvent } from '@Contexts/Payments/Application/Commands/RetryDepositHold/RetryDepositHoldCommandEvent';
import { WaiveDepositCommandEvent } from '@Contexts/Payments/Application/Commands/WaiveDeposit/WaiveDepositCommandEvent';
import { GetDepositQueryHandler } from '@Contexts/Payments/Application/Queries/GetDeposit/GetDepositQueryHandler';

/** An event venue's deposit over HTTP (the event-venues storm): read by its parties, held again by its traveller, waived by its host. */
export class FastifyDepositController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** The deposit of the booking; 401 for a caller nobody signed in, 404 for a booking with none or one the caller may not read. */
  async deposit(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetDepositQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotFound' ? 404 : 400;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  /** Accepted at once; the deposit as it stands after the provider's answer is the operation's result. */
  async retryDepositHold(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RetryDepositHoldCommandEvent.set({ bookingId: req.params.id }));
  }

  /** Accepted at once; whether the caller may waive it is decided when the operation runs. */
  async waiveDeposit(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(WaiveDepositCommandEvent.set({ bookingId: req.params.id }));
  }
}
