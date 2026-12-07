import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';
import { StartActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/StartActingAs/StartActingAsCommandEvent';
import { StartedActing } from '@Contexts/Accounts/Application/Commands/StartActingAs/StartActingAsCommandHandler';
import { EndActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/EndActingAs/EndActingAsCommandEvent';
import { GetActingSessionQueryHandler } from '@Contexts/Accounts/Application/Queries/GetActingSession/GetActingSessionQueryHandler';
import { FindAccountByEmailQueryHandler } from '@Contexts/Accounts/Application/Queries/FindAccountByEmail/FindAccountByEmailQueryHandler';

/**
 * An administrator acting as an account (ADR 125). Starting and ending are answered at once, as the token the site switches to is
 * the answer; the reads answer 401 with no one signed in, 403 for a caller who is no administrator and 404 for nothing found.
 */
export class FastifyActingController {
  #module: Module;
  #tokens: ITokens;

  constructor({ module, tokens }: { module: Module; tokens: ITokens }) {
    this.#module = module;
    this.#tokens = tokens;
  }

  /**
   * Answered at once, `201 { id, token, accountId, endsAt }`: the token is the account's, naming the administrator and the session,
   * issued here from the operation's result and never kept in it, as signing in issues its own. A refusal is its rule, by name.
   */
  async startActingAs(req: FastifyRequest<{ Body: { accountId: string; reason: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(
      StartActingAsCommandEvent.set({ accountId: req.body.accountId, reason: req.body.reason }),
      {
        status: 201,
        present: async result => {
          const started = result as StartedActing;
          const token = await this.#tokens.issueActing(started.accountId, started.sessionEpoch, {
            administratorId: started.administratorId,
            sessionId: started.id,
          });
          return { id: started.id, token, accountId: started.accountId, endsAt: started.endsAt };
        },
      },
    );
  }

  /** Answered at once, `{ id, endedAt }`: the administrator ends their session, with their own token or with the session's. */
  async endActingAs(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(EndActingAsCommandEvent.set({ sessionId: req.params.id }));
  }

  /** The administrator's open session, or 404 when they act as nobody. */
  async getActingSession(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetActingSessionQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) {
      return reply
        .code(result.error.type === 'NotFound' ? 404 : 403)
        .send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  /** An account found by its email, for an administrator; 404 when none has it. */
  async findAccountByEmail(req: FastifyRequest<{ Querystring: { email: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(FindAccountByEmailQueryHandler)
      .handle({ email: req.query.email }, req.executionContext);
    if (result.isFailure()) {
      return reply
        .code(result.error.type === 'NotFound' ? 404 : 403)
        .send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }
}
