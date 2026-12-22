import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ReleaseProviderRequestCommandEvent } from '@Contexts/Payments/Application/Commands/ReleaseProviderRequest/ReleaseProviderRequestCommandEvent';
import { GetProviderRequestsInFlightQueryHandler } from '@Contexts/Payments/Application/Queries/GetProviderRequestsInFlight/GetProviderRequestsInFlightQueryHandler';

/** The requests to the provider with no certain answer, over HTTP, for an administrator (ADR 206): listing them, releasing one. */
export class FastifyProviderRequestsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** The requests with no certain answer, the oldest first; 401 to nobody signed in, 403 to anyone who is not an administrator. */
  async inFlight(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetProviderRequestsInFlightQueryHandler)
      .handle(undefined, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotAnAdministrator' ? 403 : 422;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  /** Answered at once: 200, 403 to anyone who is not an administrator, 404 to no such key, 422 to a request that is not held. */
  async release(req: FastifyRequest<{ Params: { key: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(ReleaseProviderRequestCommandEvent.set({ key: req.params.key }));
  }
}
