import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { MarkTeamConversationReadCommandEvent } from '@Contexts/Messaging/Application/Commands/MarkTeamConversationRead/MarkTeamConversationReadCommandEvent';
import { MessageAccountsCommandEvent } from '@Contexts/Messaging/Application/Commands/MessageAccounts/MessageAccountsCommandEvent';
import { WriteToTeamCommandEvent } from '@Contexts/Messaging/Application/Commands/WriteToTeam/WriteToTeamCommandEvent';
import { CountAudienceQueryHandler } from '@Contexts/Messaging/Application/Queries/CountAudience/CountAudienceQueryHandler';
import { GetMyTeamConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetMyTeamConversation/GetMyTeamConversationQueryHandler';
import { GetTeamConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetTeamConversation/GetTeamConversationQueryHandler';
import { GetTeamConversationsQueryHandler } from '@Contexts/Messaging/Application/Queries/GetTeamConversations/GetTeamConversationsQueryHandler';

/**
 * The conversations with the Port Ouvert team (ADR 133): a command is accepted at once and its outcome followed by the operation; a read
 * answers now. A read of the administrators refuses anyone else with 403.
 */
export class FastifyTeamConversationController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once: who may write as the team, the audience and the text are decided when the operation runs. */
  async messageAccounts(
    req: FastifyRequest<{
      Body: { audience: { kind: string; accountIds?: string[] }; text: string; approvalId?: string };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      MessageAccountsCommandEvent.set({
        audience: { kind: req.body.audience.kind, accountIds: req.body.audience.accountIds ?? [] },
        text: req.body.text,
        ...(req.body.approvalId ? { approvalId: req.body.approvalId } : {}),
      }),
    );
  }

  /** Accepted at once: the text is checked when the operation runs; the conversation's id is its result. */
  async writeToTeam(req: FastifyRequest<{ Body: { text: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(WriteToTeamCommandEvent.set({ text: req.body.text }));
  }

  /** Accepted at once: marked read for the caller's side when the operation runs. */
  async readTeamConversation(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(MarkTeamConversationReadCommandEvent.set({ conversationId: req.params.id }));
  }

  /** The caller's conversation with the team; `id` null when there is none yet. */
  async myTeamConversation(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetMyTeamConversationQueryHandler).handle({}, req.executionContext);
    return this.#answer(result, reply);
  }

  /** Every conversation with the team, for an administrator. */
  async teamConversations(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetTeamConversationsQueryHandler).handle({}, req.executionContext);
    return this.#answer(result, reply);
  }

  /** One conversation with the team, for an administrator. */
  async teamConversation(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetTeamConversationQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** How many accounts an audience holds now, for an administrator. */
  async countAudience(
    req: FastifyRequest<{ Querystring: { kind: string; accountIds?: string; text?: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const accountIds = (req.query.accountIds ?? '')
      .split(',')
      .map(each => each.trim())
      .filter(Boolean);
    const result = await this.#module
      .getQuery(CountAudienceQueryHandler)
      .handle({ kind: req.query.kind, accountIds, text: req.query.text }, req.executionContext);
    return this.#answer(result, reply);
  }

  #answer(result: IResult<unknown>, reply: FastifyReply) {
    if (result.isSuccess()) return result.data;
    const type = result.error.type;
    const status = type === 'NotAnAdministrator' ? 403 : type === 'NotFound' ? 404 : type === 'NotAllowed' ? 401 : 400;
    return reply.code(status).send({ message: result.error.message, error: type });
  }
}
