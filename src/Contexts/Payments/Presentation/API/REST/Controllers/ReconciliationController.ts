import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { NotAllowedException } from '@Architecture/Domain';

import {
  ReconcileQuery,
  ReconcileQueryHandler,
} from '@Contexts/Payments/Application/Queries/Reconcile/ReconcileQueryHandler';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import {
  NotAnAdministrator,
  ReconciliationDateInvalid,
} from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

/**
 * A day's reconciliation, for an administrator alone: a refusal is a 403 for anyone else, a 400 when the day is not one, and a 503
 * when the provider does not answer (docs/adr/0039-reconciliation-and-its-administrators.md).
 */
export class ReconciliationController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async reconcile(req: FastifyRequest<{ Querystring: ReconcileQuery }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(ReconcileQueryHandler)
      .handle({ date: req.query.date }, req.executionContext);
    if (result.isFailure()) {
      const { error } = result;
      if (error instanceof NotAnAdministrator || error instanceof NotAllowedException) reply.code(403);
      else if (error instanceof ReconciliationDateInvalid) reply.code(400);
      else if (error instanceof PaymentProviderUnavailable) reply.code(503);
      else reply.code(500);
      return { message: error.message };
    }
    return result.data;
  }
}
