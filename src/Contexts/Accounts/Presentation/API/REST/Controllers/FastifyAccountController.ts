import { FastifyReply, FastifyRequest } from 'fastify';

import { Exception, NotAllowedException, NotFoundException } from '@Architecture/Domain';
import { Module } from '@Architecture/Application';

import { SignUpCommandEvent, SignUpPayload } from '@Contexts/Accounts/Application/Commands';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries';
import { Authentication } from '@Contexts/Accounts/Application/Authentication/Authentication';
import { InvalidCredentials } from '@Contexts/Accounts/Domain/Account/AccountExceptions';

export class FastifyAccountController {
  #module: Module;
  #authentication: Authentication;

  constructor({ module, authentication }: { module: Module; authentication: Authentication }) {
    this.#module = module;
    this.#authentication = authentication;
  }

  /** `202 { operationId }`: the outcome, and the new account's id as its result, are read at the operation. */
  async signUp(req: FastifyRequest<{ Body: SignUpPayload }>, reply: FastifyReply) {
    const { email, password, roles } = req.body;
    const operation = req.executionContext.eventBus.publish(
      SignUpCommandEvent.set({ email, password, roles }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Answers at once: signing in changes nothing. */
  async signIn(req: FastifyRequest<{ Body: { email: string; password: string } }>, reply: FastifyReply) {
    const result = await this.#authentication.signIn(req.body);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async getMyAccount(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyAccountQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof InvalidCredentials || error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else reply.code(400);

    return { message: error.message };
  }
}
