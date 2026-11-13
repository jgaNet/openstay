import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { PausePayoutsCommandEvent } from '@Contexts/Payments/Application/Commands/PausePayouts/PausePayoutsCommandEvent';
import { ResumePayoutsCommandEvent } from '@Contexts/Payments/Application/Commands/ResumePayouts/ResumePayoutsCommandEvent';
import { GetPayoutStatusQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutStatus/GetPayoutStatusQueryHandler';

/** The administrator's pause of the payouts over HTTP (feature 100): pausing, resuming and reading whether they are paused. */
export class FastifyPayoutPauseController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once: 200 with the status, 403 to anyone who is not an administrator, 422 to a pause while paused or a reason that is not allowed. */
  async pause(req: FastifyRequest<{ Body: { reason: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(PausePayoutsCommandEvent.set({ reason: req.body.reason }));
  }

  /** Answered at once: 200 with the status, 403 to anyone who is not an administrator, 422 to a resume when not paused. */
  async resume(_req: FastifyRequest, reply: FastifyReply) {
    return reply.awaitCommand(ResumePayoutsCommandEvent.set({}));
  }

  /** Whether payouts are paused; 403 to anyone who is not an administrator. */
  async status(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetPayoutStatusQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotAnAdministrator' ? 403 : 422;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }
}
