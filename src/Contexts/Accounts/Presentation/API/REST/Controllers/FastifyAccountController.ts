import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';
import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { SignInQueryHandler } from '@Contexts/Accounts/Application/Queries/SignIn/SignInQueryHandler';

export class FastifyAccountController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the new account's id is the operation's result. */
  async signUp(
    req: FastifyRequest<{ Body: { email: string; password: string; roles: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SignUpCommandEvent.set(req.body));
  }

  async signIn(req: FastifyRequest<{ Body: { email: string; password: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(SignInQueryHandler).handle(req.body, req.executionContext);

    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }

  async getMyAccount(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyAccountQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }

  /** Accepted at once: the account closes itself, and the outcome is followed at the operation (request 50). */
  async closeMyAccount(_: FastifyRequest, reply: FastifyReply) {
    return reply.acceptCommand(CloseAccountCommandEvent.set({}));
  }

  async exportMyData(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(ExportMyDataQueryHandler).handle({}, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }
}
