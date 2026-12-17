import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { ClearTraderInformationCommandEvent } from '@Contexts/Accounts/Application/Commands/ClearTraderInformation/ClearTraderInformationCommandEvent';
import { DeclareTraderInformationCommandEvent } from '@Contexts/Accounts/Application/Commands/DeclareTraderInformation/DeclareTraderInformationCommandEvent';
import { GetTraderInformationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTraderInformation/GetTraderInformationQueryHandler';

/** A host's trader information, over HTTP (request 78). */
export class FastifyTraderController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; whether the caller is a host and the texts are allowed is the operation's to say. */
  async declare(
    req: FastifyRequest<{
      Body: {
        legalName: string;
        registrationNumber: string;
        address: string;
        mediator?: { name: string; website: string } | null;
      };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      DeclareTraderInformationCommandEvent.set({
        legalName: req.body.legalName,
        registrationNumber: req.body.registrationNumber,
        address: req.body.address,
        mediator: req.body.mediator ?? null,
      }),
    );
  }

  /** Accepted at once; whether the caller is a host is the operation's to say. */
  async clear(_: FastifyRequest, reply: FastifyReply) {
    return reply.acceptCommand(ClearTraderInformationCommandEvent.set({}));
  }

  async read(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetTraderInformationQueryHandler)
      .handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  /** What is not there for the caller is 404 (a private host); a caller who is not a host is 403. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotFound' ? 404 : result.error.type === 'NotAHost' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
