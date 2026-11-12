import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { HostsReport } from './hosts-report';

/**
 * The yearly report on hosts route (request 94). Only a signed-in administrator reads it: anyone signed out is refused (401), and
 * anyone else (403) before the year is read. A year that is not four digits is refused (400). Reading it changes nothing.
 */
export async function hostsReportRoutes(
  app: FastifyInstance,
  { accounts, administrators, report }: { accounts: Accounts; administrators: Administrators; report: HostsReport },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get<{ Querystring: { year?: string } }>(
    '/admin/hosts-report',
    { preValidation: administrator },
    async (request, reply) => reply.code(200).send(await report.of(request.query.year)),
  );
}
