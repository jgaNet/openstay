import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import {
  CreateOrganisationCommandEvent,
  CreateOrganisationPayload,
} from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandEvent';
import { GetMyOrganisationsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyOrganisations/GetMyOrganisationsQueryHandler';
import { GetOrganisationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetOrganisation/GetOrganisationQueryHandler';

/** The organisations' HTTP face: creating one is a command answered 202, reading one is a query. */
export class FastifyOrganisationController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async create(req: FastifyRequest<{ Body: CreateOrganisationPayload }>, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const operation = req.executionContext.eventBus.publish(
      CreateOrganisationCommandEvent.set(req.body),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetOrganisationQueryHandler).handle(req.params.id, req.executionContext);

    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  async mine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module.getQuery(GetMyOrganisationsQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }
}
