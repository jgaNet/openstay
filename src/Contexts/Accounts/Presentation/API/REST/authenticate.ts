import { FastifyRequest } from 'fastify';

import { Role } from '@SharedKernel/Domain';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';

/**
 * Who is calling, from `Authorization: Bearer <token>`. A token that proves nothing leaves the
 * caller anonymous, and the route then refuses with 401 if it needs someone signed in.
 */
export function bearerAuthenticator(tokens: ITokens) {
  return async (request: FastifyRequest): Promise<void> => {
    const match = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '');
    if (!match) return;

    const subjectId = await tokens.verify(match[1]);
    if (subjectId) request.auth = { subjectId, role: Role.USER };
  };
}
