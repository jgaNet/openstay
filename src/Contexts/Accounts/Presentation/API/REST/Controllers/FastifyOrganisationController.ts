import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { CreateOrganisationCommandEvent } from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandEvent';
import { GetMyOrganisationsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyOrganisations/GetMyOrganisationsQueryHandler';
import { GetOrganisationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetOrganisation/GetOrganisationQueryHandler';

export class FastifyOrganisationController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the new organisation's id is the operation's result. A caller nobody signed in is a 401. */
  async create(req: FastifyRequest<{ Body: { name: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      CreateOrganisationCommandEvent.set({ name: req.body.name }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** The organisation, for its owner alone: anyone else is answered as if it did not exist. */
  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetOrganisationQueryHandler)
      .handle({ organisationId: req.params.id }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }

  /** The organisations the caller owns, the most recently created first. */
  async getMine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyOrganisationsQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }
}
