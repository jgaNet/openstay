import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isAdministrator } from '../accounts/administrators';
import { parseDate } from '../listings/dates';
import { PaymentProvider, ProviderError } from './payment-provider';
import { reconcile } from './reconciliation';
import type { StatementStore } from './statement-store';

function fail(reply: FastifyReply, status: number, error: string) {
  return reply.code(status).send({ error });
}

/**
 * Registers the reconciliation route on `api`, which is already under the API prefix. An administrator (whose email is in
 * `admins`) compares, for one day, the provider's transactions with OpenStay's own movements of money: every mismatch, and
 * how many movements agree. The provider is read at the day only; without one, the route is refused.
 */
export function registerReconciliationRoutes(
  api: FastifyInstance,
  admins: ReadonlySet<string>,
  statements: StatementStore,
  accounts: AccountStore,
  provider: PaymentProvider | undefined,
): void {
  api.get<{ Querystring: Record<string, unknown> }>('/admin/reconciliation', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, 401, 'a valid bearer token is required');
    }
    if (!isAdministrator(admins, account.email)) {
      return fail(reply, 403, 'only an administrator can do this');
    }
    const { date } = request.query;
    if (typeof date !== 'string') {
      return fail(reply, 400, 'date must be a date written YYYY-MM-DD');
    }
    if (parseDate(date) === undefined) {
      return fail(reply, 422, 'date must be a real date written YYYY-MM-DD');
    }
    if (provider === undefined) {
      return fail(reply, 503, 'payments are not set up on this server');
    }
    try {
      const transactions = await provider.transactions(date);
      const { matched, mismatches } = reconcile(transactions, await statements.settledOn(date));
      return reply.code(200).send({ date, matched, mismatches });
    } catch (error) {
      if (error instanceof ProviderError) {
        return fail(reply, 502, "the payment provider's transactions could not be read; try again");
      }
      throw error;
    }
  });
}
