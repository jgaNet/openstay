import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetReportQueryHandler } from '@Contexts/Moderation/Application/Queries';

/** An administrator's reading of a report over HTTP. */
export class FastifyReportsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetReportQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) {
      const status =
        result.error.type === 'NotAnAdministrator' ? 403 : result.error.type === 'ReportNotFound' ? 404 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
