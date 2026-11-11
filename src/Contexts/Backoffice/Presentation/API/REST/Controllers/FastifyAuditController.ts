import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetAuditEntriesQueryHandler } from '@Contexts/Backoffice/Application/Queries/GetAuditEntries/GetAuditEntriesQueryHandler';

/** The audit log over HTTP: the entries about one subject, read by an administrator (ADR 70). */
export class FastifyAuditController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** The entries about `subjectId`, the oldest first; `[]` when there is none. Anyone who is not an administrator is refused with 403. */
  async list(req: FastifyRequest<{ Querystring: { subjectId: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetAuditEntriesQueryHandler)
      .handle({ subjectId: req.query.subjectId }, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  #status(type: string): number {
    return type === 'NotAnAdministrator' ? 403 : 400;
  }
}
