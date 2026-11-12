import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { GetPaymentCostsQueryHandler } from '@Contexts/Payments/Application/Queries/GetPaymentCosts/GetPaymentCostsQueryHandler';

type PaymentCostsRequest = { month: string; currency?: string };

/** The administrator's payment costs of a month over HTTP, read at once (feature 83). */
export class FastifyPaymentCostsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async costsOfMonth(req: FastifyRequest<{ Querystring: PaymentCostsRequest }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetPaymentCostsQueryHandler)
      .handle({ month: req.query.month, currency: req.query.currency }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** Who is not an administrator is 403; a month that is not a month is 400, with the reason the domain gave. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAnAdministrator' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
