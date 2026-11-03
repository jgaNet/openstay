import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import {
  ConcurrencyConflictException,
  Exception,
  NotAllowedException,
  NotFoundException,
  UnknownException,
} from '@Architecture/Domain';

import { EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import {
  CloseAccountCommandEvent,
  CloseAccountCommandHandler,
  SignInCommandEvent,
  SignInCommandHandler,
  SignUpCommandEvent,
  SignUpCommandHandler,
} from '@Contexts/Accounts/Application/Commands';
import { ExportMyDataQueryHandler, GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

/** The accounts' requests. Each answers at once: a refusal is the Result's error, mapped to its status here. */
export class AccountController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async signUp(
    req: FastifyRequest<{ Body: { email: string; password: string; roles: string[] } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(SignUpCommandHandler),
      SignUpCommandEvent.set(req.body),
      req.executionContext,
    );

    if (result.isFailure()) return this.refuse(reply, result.error);
    reply.code(201);
    return result.data;
  }

  async signIn(req: FastifyRequest<{ Body: { email: string; password: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(SignInCommandHandler),
      SignInCommandEvent.set(req.body),
      req.executionContext,
    );

    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async me(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyAccountQueryHandler).handle(undefined, req.executionContext);

    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async exportMyData(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(ExportMyDataQueryHandler).handle(undefined, req.executionContext);

    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  /** The signed-in account closes itself: it answers 204 once closed, and is refused while a stay is to come (docs/adr/0051). */
  async close(req: FastifyRequest, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(CloseAccountCommandHandler),
      CloseAccountCommandEvent.set({}),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(204);
    return undefined;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof EmailAlreadyUsed || error instanceof ConcurrencyConflictException) reply.code(409);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }
}
