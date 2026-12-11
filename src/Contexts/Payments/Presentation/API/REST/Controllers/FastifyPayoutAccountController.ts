import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { GetPayoutSessionQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutSession/GetPayoutSessionQueryHandler';

/** The signed-in host's payout account over HTTP: opened at once and followed at its operation, and read at once. */
export class FastifyPayoutAccountController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the account's id, status and onboarding link are the operation's result. */
  async open(_: FastifyRequest, reply: FastifyReply) {
    return reply.acceptCommand(OpenPayoutAccountCommandEvent.set({}));
  }

  async get(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetPayoutAccountQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  /** The session of the Payouts page, asked of the provider at each read (the payouts-page storm). */
  async session(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetPayoutSessionQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403, and a host with no account yet is 404; the account is never another host's. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : result.error.type === 'NotFound' ? 404 : 400;
      // The refusal carries the rule's name, which the site translates (PaymentProviderNotConfigured, PaymentProviderUnavailable…).
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }
}
