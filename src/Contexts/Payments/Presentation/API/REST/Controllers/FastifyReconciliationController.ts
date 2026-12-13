import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { ReconcileQueryHandler } from '@Contexts/Payments/Application/Queries/Reconcile/ReconcileQueryHandler';

type ReconcileRequest = { date: string };

/** The administrator's reconciliation of a day over HTTP: the provider's transactions against Port Ouvert's ledger, read at once (ADR 41). */
export class FastifyReconciliationController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async reconcile(req: FastifyRequest<{ Querystring: ReconcileRequest }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(ReconcileQueryHandler)
      .handle({ date: req.query.date }, req.executionContext);
    return this.#answer(result, reply);
  }

  /**
   * Who is not an administrator is 403; a day that is not a day is 400; a provider that cannot answer is 502, and a server with no
   * provider is 503, each with the reason the domain gave.
   */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = statusOf(result.error.type);
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}

function statusOf(type: string): number {
  switch (type) {
    case 'NotAnAdministrator':
      return 403;
    case 'PaymentProviderUnavailable':
      return 502;
    case 'PaymentProviderNotConfigured':
      return 503;
    default:
      return 400;
  }
}
