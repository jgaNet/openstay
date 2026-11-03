import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isProblem, type Problem } from '../listings/listing-description';
import { describeYear, earningsByMonth } from './earnings';
import type { StatementStore } from './statement-store';

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the host's earnings route on `api`, which is already under the API prefix. A host sees the money of their own
 * bookings for a year, month by month: what was charged, the provider's fees, what was refunded and what was paid out, each
 * by when the provider settled it.
 */
export function registerEarningsRoutes(api: FastifyInstance, statements: StatementStore, accounts: AccountStore): void {
  api.get<{ Querystring: Record<string, unknown> }>('/hosts/me/earnings', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, { status: 401, error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return fail(reply, { status: 403, error: 'only a host can do this' });
    }
    const year = describeYear(request.query.year);
    if (isProblem(year)) {
      return fail(reply, year);
    }
    const movements = await statements.movementsOf(account.id, `${year}-01-01`, `${year}-12-31`);
    return reply.code(200).send(earningsByMonth(movements, year));
  });
}
