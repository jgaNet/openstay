import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { GetMyReceiptsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyReceipts/GetMyReceiptsQueryHandler';
import { ReceiptView } from '@Contexts/Payments/Domain/Receipt/ReceiptReadModels';

/** The signed-in account's receipts over HTTP: read at once, the most recent first (feature 46). */
export class FastifyReceiptsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async listReceipts(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result: IResult<ReceiptView[]> = await this.#module
      .getQuery(GetMyReceiptsQueryHandler)
      .handle(undefined, req.executionContext);
    // The only refusal is the sign-in check the controller made above, so a failed result is an unauthenticated caller.
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }
}
