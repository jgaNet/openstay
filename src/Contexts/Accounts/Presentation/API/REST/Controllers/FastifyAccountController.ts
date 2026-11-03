import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';
import { SignUpCommandEvent, SignUpPayload } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { SignInInput, SignInQueryHandler } from '@Contexts/Accounts/Application/Queries/SignIn/SignInQueryHandler';

/** The accounts' HTTP face: sign-up is a command answered 202, sign-in and reading one's account are queries. */
export class FastifyAccountController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async signUp(req: FastifyRequest<{ Body: SignUpPayload }>, reply: FastifyReply) {
    const operation = req.executionContext.eventBus.publish(SignUpCommandEvent.set(req.body), req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  async signIn(req: FastifyRequest<{ Body: SignInInput }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(SignInQueryHandler).handle(req.body, req.executionContext);

    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }

  async getMyAccount(req: FastifyRequest, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module.getQuery(GetMyAccountQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** Everything OpenStay holds about the signed-in person, for themselves only (feature 49). */
  async exportMyData(req: FastifyRequest, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module.getQuery(ExportMyDataQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** The signed-in account closes itself: a command, answered 202; it is refused while a stay is to come (feature 50). */
  async closeMyAccount(req: FastifyRequest, reply: FastifyReply) {
    const operation = req.executionContext.eventBus.publish(CloseAccountCommandEvent.set({}), req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
