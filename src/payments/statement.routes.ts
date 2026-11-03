import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { describeNights } from '../listings/calendar';
import { isProblem, type Problem } from '../listings/listing-description';
import type { StatementStore } from './statement-store';
import { statementOf } from './statement';

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the host's statement route on `api`, which is already under the API prefix. A host sees the money of their own
 * bookings only: each movement of a range of days, oldest first, and the balance by its end.
 */
export function registerStatementRoutes(
  api: FastifyInstance,
  statements: StatementStore,
  accounts: AccountStore,
): void {
  api.get<{ Querystring: Record<string, unknown> }>('/hosts/me/statement', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, { status: 401, error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return fail(reply, { status: 403, error: 'only a host can do this' });
    }
    const range = describeNights(request.query.from, request.query.to);
    if (isProblem(range)) {
      return fail(reply, range);
    }
    const { lines, balance } = statementOf(await statements.movementsOf(account.id, range.to), range.from, range.to);
    return reply.code(200).send({ lines, balance });
  });
}
