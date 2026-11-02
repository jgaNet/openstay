import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';

/** The signed-in host's payout account over HTTP: opened at once and followed at its operation, and read at once. */
export class FastifyPayoutAccountController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the account's id, status and onboarding link are the operation's result. */
  async open(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      OpenPayoutAccountCommandEvent.set({}),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async get(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetPayoutAccountQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403, and a host with no account yet is 404; the account is never another host's. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : result.error.type === 'NotFound' ? 404 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
