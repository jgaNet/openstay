import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetCalendarConflictsQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendarConflicts/GetCalendarConflictsQueryHandler';

export class FastifyCalendarConflictsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** A caller nobody signed in is a 401; a listing the caller may not read is a 404, the same as one that is not there (feature 97). */
  async conflicts(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetCalendarConflictsQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }
}
