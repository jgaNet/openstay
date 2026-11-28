import { FastifyRequest } from 'fastify';

import { Role } from '@SharedKernel/Domain';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

/**
 * Who is calling, from `Authorization: Bearer <token>`. A token that proves nothing, or that the account no longer stands
 * behind (it is suspended, or its session epoch moved on: request 66), leaves the caller anonymous, and the route then
 * refuses with 401 if it needs someone signed in.
 */
export function bearerAuthenticator(tokens: ITokens, accounts: IAccountQueries) {
  return async (request: FastifyRequest): Promise<void> => {
    const match = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '');
    if (!match) return;

    const claims = await tokens.verify(match[1]);
    if (!claims) return;
    if (!(await accounts.isCurrentSession(claims.accountId, claims.sessionEpoch))) return;

    request.auth = { subjectId: claims.accountId, role: Role.USER };
  };
}
