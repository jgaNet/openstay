import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { AuditLog } from './audit';

/**
 * The audit log route (request 67): an administrator reads the entries about one subject, the oldest first. Anyone signed out is
 * refused (401), and anyone else is refused (403) before the query is read, so a request without a subject is refused only for an
 * administrator (400).
 */
export async function auditRoutes(
  app: FastifyInstance,
  { accounts, administrators, audit }: { accounts: Accounts; administrators: Administrators; audit: AuditLog },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get<{ Querystring: { subjectId: string } }>(
    '/admin/audit',
    {
      schema: {
        querystring: {
          type: 'object',
          required: ['subjectId'],
          properties: { subjectId: { type: 'string', minLength: 1 } },
        },
      },
      preValidation: administrator,
    },
    async (request, reply) => reply.code(200).send(await audit.about(request.query.subjectId)),
  );
}
