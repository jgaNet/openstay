import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';
import {
  ConcurrencyConflictException,
  Exception,
  IResult,
  NotAllowedException,
  NotFoundException,
  UnknownException,
} from '@Architecture/Domain';

import {
  AddMemberCommandEvent,
  AddMemberCommandHandler,
  CreateOrganisationCommandEvent,
  CreateOrganisationCommandHandler,
  RemoveMemberCommandEvent,
  RemoveMemberCommandHandler,
} from '@Contexts/Accounts/Application/Commands';
import { GetMyOrganisationsQueryHandler, GetOrganisationQueryHandler } from '@Contexts/Accounts/Application/Queries';
import { NotAHost, NotTheOwnerOfOrganisation } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';

/** The organisations' requests. Each answers at once: a refusal is the Result's error, mapped to its status here. */
export class OrganisationController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async create(req: FastifyRequest<{ Body: { name: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(CreateOrganisationCommandHandler),
      CreateOrganisationCommandEvent.set(req.body),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(201);
    return result.data;
  }

  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetOrganisationQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async mine(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyOrganisationsQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  /** The owner brings an account in by its email, as a manager or a viewer; an account already in changes its permission. */
  async addMember(
    req: FastifyRequest<{ Params: { id: string }; Body: { email: string; role: string } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(AddMemberCommandHandler),
      AddMemberCommandEvent.set({
        organisationId: req.params.id,
        email: req.body.email,
        permission: req.body.role,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  /** The owner removes a member; what the member had on the organisation's listings is lost at once. */
  async removeMember(req: FastifyRequest<{ Params: { id: string; accountId: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(RemoveMemberCommandHandler),
      RemoveMemberCommandEvent.set({ organisationId: req.params.id, accountId: req.params.accountId }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  private answerNoContent(reply: FastifyReply, result: IResult<unknown>) {
    if (result.isFailure()) return this.refuse(reply, result.error);
    reply.code(204);
    return undefined;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotAHost || error instanceof NotTheOwnerOfOrganisation) reply.code(403);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof ConcurrencyConflictException) reply.code(409);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }
}
