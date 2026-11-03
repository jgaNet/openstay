import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isProblem, type Problem } from '../listings/listing-description';
import { collectedByCity, describeMonth } from './tourist-tax';
import type { TouristTaxStore } from './tourist-tax-store';

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the host's tourist tax route on `api`, which is already under the API prefix. A host sees what their own
 * bookings collected in tourist tax in a month, per city, for the city's remittance.
 */
export function registerTouristTaxRoutes(api: FastifyInstance, taxes: TouristTaxStore, accounts: AccountStore): void {
  api.get<{ Querystring: Record<string, unknown> }>('/hosts/me/tourist-tax', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, { status: 401, error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return fail(reply, { status: 403, error: 'only a host can do this' });
    }
    const month = describeMonth(request.query.month);
    if (isProblem(month)) {
      return fail(reply, month);
    }
    return reply.code(200).send(collectedByCity(await taxes.paidStaysIn(account.id, month)));
  });
}
