import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { SetBankDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/SetBankDetails/SetBankDetailsCommandEvent';
import { GetBankDetailsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBankDetails/GetBankDetailsQueryHandler';
import { GetPaymentInstructionsQueryHandler } from '@Contexts/Payments/Application/Queries/GetPaymentInstructions/GetPaymentInstructionsQueryHandler';

/** A host's bank details, and the payment instructions a traveller reads from them, over HTTP (ADR 72). */
export class FastifyBankDetailsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; whether the IBAN and the holder are allowed, and whether the caller is a host, is the operation's to say. */
  async set(req: FastifyRequest<{ Body: { iban: string; holder: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetBankDetailsCommandEvent.set({ iban: req.body.iban, holder: req.body.holder }));
  }

  async read(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetBankDetailsQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  async instructions(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetPaymentInstructionsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** What is not there for the caller is 404; a caller who is not a host is 403. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotFound' ? 404 : result.error.type === 'NotAHost' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
