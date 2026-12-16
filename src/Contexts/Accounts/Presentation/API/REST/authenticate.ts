import { FastifyRequest } from 'fastify';

import { Role } from '@SharedKernel/Domain';
import { CommandEvent, IResult } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';
import { IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAccountLinkQueries } from '@Contexts/Accounts/Domain/AccountLink/Ports/IAccountLinkQueries';
import { IAgentAccessQueries } from '@Contexts/Accounts/Domain/AgentAccess/Ports/IAgentAccessQueries';
import { AccessRevoked } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccessExceptions';
import { LinkSubjectCommandEvent } from '@Contexts/Accounts/Application/Commands/LinkSubject/LinkSubjectCommandEvent';
import { LinkedSubject } from '@Contexts/Accounts/Application/Commands/LinkSubject/LinkSubjectCommandHandler';
import { IActingSessionQueries } from '@Contexts/Accounts/Domain/ActingSession/Ports/IActingSessionQueries';
import { ActingSessionEnded } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionExceptions';

/** What the transport lends the authentication: a way to run a command, as a route would, before anyone is signed in. */
export type RunCommand = (command: CommandEvent<unknown>) => Promise<IResult<unknown> | undefined>;

/** A caller the authentication refuses outright, by name, before any route runs: the status the refusal has, and the rule. */
export interface AuthenticationRefusal {
  status: number;
  error: string;
  message: string;
}

/** The tokens the authorization server issues, whose they are (ADR 103), and which clients the person still lets act (ADR 104). */
export interface DelegatedSignIn {
  tokens: IDelegatedTokens;
  links: IAccountLinkQueries;
  agents: IAgentAccessQueries;
}

/** The acting sessions a token of one is checked against at each request (ADR 125), and the one clock that says when it is. */
export interface ActingSignIn {
  sessions: IActingSessionQueries;
  clock: Clock;
}

/**
 * Who is calling, from `Authorization: Bearer <token>`. Akoste's own token first (ADR 2): one that proves nothing, or that
 * the account no longer stands behind (it is suspended, or its session epoch moved on: request 66), leaves the caller
 * anonymous, and the route then refuses with 401 if it needs someone signed in.
 *
 * Then an authorization server's. A token Akoste's own issued (ADR 137) names the account itself and the session epoch the
 * person signed in at: one the account has moved on from (a new password, every session ended, a suspension) leaves the
 * caller anonymous, as the web's tokens do. A token of the provider's (ADR 103): a token it signed for Akoste's resource names a subject, and the subject's
 * standing link says which account calls. A subject not linked yet is linked now, through the LinkSubject command the
 * transport runs for the authentication, as a client could itself; a subject nobody answers to stays anonymous, and the
 * refusal says why when the client asks for the link itself. An account that is suspended or closed leaves the caller
 * anonymous too, as its own tokens would. The caller is then the account, acting through the client the token names
 * (`request.agent`, ADR 104): a client the account revoked is refused at once, by name, whatever the route (AccessRevoked).
 *
 * A token of an acting session (ADR 125) is the account's token naming the administrator acting as it: the caller is the account,
 * and `request.auth.actingAdministratorId` the administrator. The session is asked at each request, through Accounts' read model
 * and at the one clock: one ended, or past its hour, is refused at once, by name, whatever the route (ActingSessionEnded, 401); so
 * is one whose administrator is no longer one, suspended, closed or taken off the list (ADR 155).
 */
export function bearerAuthenticator(
  tokens: ITokens,
  accounts: IAccountQueries,
  delegated?: DelegatedSignIn,
  acting?: ActingSignIn,
) {
  return async (request: FastifyRequest, run?: RunCommand): Promise<AuthenticationRefusal | void> => {
    const match = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '');
    if (!match) return;
    const token = match[1];

    const claims = await tokens.verify(token);
    if (claims) {
      if (!(await accounts.isCurrentSession(claims.accountId, claims.sessionEpoch))) return;
      if (claims.acting) {
        // The session ends with its administrator's standing too (ADR 155): one suspended, closed or no longer listed acts no more.
        if (
          !acting ||
          !(await acting.sessions.isOpen(claims.acting.sessionId, acting.clock())) ||
          !(await accounts.isAdministrator(claims.acting.administratorId))
        ) {
          const refusal = new ActingSessionEnded();
          return { status: 401, error: refusal.type, message: refusal.message };
        }
        request.auth = {
          subjectId: claims.accountId,
          role: Role.USER,
          actingAdministratorId: claims.acting.administratorId,
        };
        return;
      }
      request.auth = { subjectId: claims.accountId, role: Role.USER };
      return;
    }

    if (!delegated) return;
    const subject = await delegated.tokens.verify(token);
    if (!subject?.clientId) return;

    // Akoste's own token names the account, at the session epoch the person signed in at (ADR 137): none is linked.
    let accountId: string | null = null;
    if (subject.sessionEpoch !== undefined) {
      if (!(await accounts.isCurrentSession(subject.subject, subject.sessionEpoch))) return;
      accountId = subject.subject;
    } else {
      accountId = await delegated.links.findAccountOf(subject.issuer, subject.subject);
    }
    if (!accountId && subject.sessionEpoch === undefined && run) {
      const linked = await run(LinkSubjectCommandEvent.set({ token }));
      if (linked?.isSuccess()) accountId = (linked.data as LinkedSubject).accountId;
    }
    if (!accountId) return;

    const account = await accounts.findAdministeredView(accountId);
    if (account?.status !== 'active') return;

    if ((await delegated.agents.standing(accountId, subject.clientId)) === 'revoked') {
      const refusal = new AccessRevoked();
      return { status: 401, error: refusal.type, message: refusal.message };
    }
    request.auth = { subjectId: accountId, role: Role.USER };
    request.agent = { clientId: subject.clientId, scopes: subject.scopes };
  };
}
