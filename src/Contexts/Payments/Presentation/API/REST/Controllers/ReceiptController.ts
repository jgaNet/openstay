import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetMyReceiptsQueryHandler } from '@Contexts/Payments/Application/Queries';

/** The receipts of the signed-in account's own money movements, read by that account alone. */
export class ReceiptController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async listMine(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyReceiptsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) {
      reply.code(401);
      return { message: result.error.message };
    }
    return result.data;
  }
}
