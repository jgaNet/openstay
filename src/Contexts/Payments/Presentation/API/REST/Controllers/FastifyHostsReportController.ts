import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { GetHostsReportQueryHandler } from '@Contexts/Payments/Application/Queries/GetHostsReport/GetHostsReportQueryHandler';

type HostsReportRequest = { year: string };

/** The administrator's yearly report on hosts over HTTP, read at once (feature 94). */
export class FastifyHostsReportController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async report(req: FastifyRequest<{ Querystring: HostsReportRequest }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetHostsReportQueryHandler)
      .handle({ year: req.query.year }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** Who is not an administrator is 403; a year that is not four digits is 400, with the reason the domain gave. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAnAdministrator' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
