import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { PaymentCosts } from './payment-costs';

const monthSchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' } },
} as const;

/**
 * The payment costs route (request 83). Only a signed-in administrator reads it: anyone signed out is refused (401), and anyone else
 * (403) before the month is read. A month that is not `YYYY-MM` is refused (400).
 */
export async function paymentCostRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    paymentCosts,
  }: { accounts: Accounts; administrators: Administrators; paymentCosts: PaymentCosts },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get<{ Querystring: { month: string } }>(
    '/admin/payment-costs',
    { schema: { querystring: monthSchema }, preValidation: administrator },
    async (request, reply) => reply.code(200).send(await paymentCosts.of(request.query.month)),
  );
}
