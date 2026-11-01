import { FastifyRequest } from 'fastify';

import { Role } from '@SharedKernel/Domain';

import { ITokenIssuer } from '@Contexts/Accounts/Application/Ports/ITokenIssuer';

/**
 * Says who is calling, from `Authorization: Bearer <token>`: a token that proves an account makes the
 * caller that account, with the role every signed-in person has. Anything else leaves the caller
 * anonymous, and a route that needs a signed-in caller refuses it with 401.
 */
export function authenticateBearer(tokens: ITokenIssuer): (request: FastifyRequest) => Promise<void> {
  return async request => {
    const match = /^Bearer (.+)$/.exec(request.headers.authorization ?? '');
    if (!match) return;

    const subjectId = tokens.verify(match[1]);
    if (subjectId) request.auth = { subjectId, role: Role.USER };
  };
}
