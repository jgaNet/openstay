import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';

type NightRangeBody = { from: string; to: string };

export class FastifyCalendarController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once: a range that makes no sense, or a caller who is not the host, is the operation's error. */
  async block(req: FastifyRequest<{ Params: { id: string }; Body: NightRangeBody }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      BlockNightsCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async unblock(req: FastifyRequest<{ Params: { id: string }; Body: NightRangeBody }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      UnblockNightsCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** A listing the caller may not see answers 404, the same as one that is not there. */
  async get(req: FastifyRequest<{ Params: { id: string }; Querystring: NightRangeBody }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetCalendarQueryHandler)
      .handle({ listingId: req.params.id, from: req.query.from, to: req.query.to }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }
}
