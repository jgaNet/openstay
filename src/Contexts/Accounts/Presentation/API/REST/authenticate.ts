import { FastifyRequest } from 'fastify';

import { Role } from '@SharedKernel/Domain';

import { ISessionTokens } from '@Contexts/Accounts/Application/Ports/ISessionTokens';

/**
 * Says who is calling, from `Authorization: Bearer <token>`. No header: anonymous. A header that is not
 * a bearer token, or a token that proves nothing: refused with 401, on every route.
 */
export function bearerAuthentication(tokens: ISessionTokens) {
  return async (request: FastifyRequest): Promise<{ status: number; message: string } | void> => {
    const header = request.headers.authorization;
    if (header === undefined) return;

    const token = /^Bearer (\S+)$/.exec(header)?.[1];
    const accountId = token ? await tokens.verify(token) : undefined;
    if (!accountId) return { status: 401, message: 'Authentication required' };

    request.auth = { subjectId: accountId, role: Role.USER };
  };
}
