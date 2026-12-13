import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetDashboardQueryHandler } from '@Contexts/Backoffice/Application/Queries/GetDashboard/GetDashboardQueryHandler';

/** The operations dashboard over HTTP, read by an administrator (feature 99). */
export class FastifyDashboardController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** The counts of what waits for Port Ouvert's people; anyone who is not an administrator is refused with 403. */
  async read(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetDashboardQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  #status(type: string): number {
    return type === 'NotAnAdministrator' ? 403 : 400;
  }
}
