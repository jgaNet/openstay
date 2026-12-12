import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { VerifyCardCommandEvent } from '@Contexts/Payments/Application/Commands/VerifyCard/VerifyCardCommandEvent';
import { GetCardCheckQueryHandler } from '@Contexts/Payments/Application/Queries/GetCardCheck/GetCardCheckQueryHandler';

/** The signed-in traveller's card check over HTTP: started at once and followed at its operation, and read at once (the free-hosting storm). */
export class FastifyCardCheckController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the check's status and the page the card is verified on are the operation's result. */
  async verifyCard(
    req: FastifyRequest<{ Body: { returnTo?: string; another?: boolean } | undefined }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      VerifyCardCommandEvent.set({ returnTo: req.body?.returnTo, another: req.body?.another === true }),
    );
  }

  /** A caller who is not signed in is 401, and one who never started a check 404. */
  async cardCheck(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetCardCheckQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) {
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    }
    return result.data;
  }
}
