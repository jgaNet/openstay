import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { SetPayoutScheduleCommandEvent } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandEvent';
import { GetPayoutScheduleQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutSchedule/GetPayoutScheduleQueryHandler';

/** The signed-in host's payout schedule over HTTP: set at once and followed at its operation, and read at once (ADR 49). */
export class FastifyPayoutScheduleController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; whether the schedule is one OpenStay pays by, and whether a weekly one names a weekday, is the operation's to say. */
  async setSchedule(req: FastifyRequest<{ Body: { schedule: string; weekday?: string | null } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetPayoutScheduleCommandEvent.set({ schedule: req.body.schedule, weekday: req.body.weekday ?? null }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async readSchedule(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetPayoutScheduleQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403; the schedule is never another host's. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
