import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { currencyOfQuery } from '../listings/currencies';
import { PaymentCosts } from './payment-costs';

const monthSchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' }, currency: { type: 'string' } },
} as const;

/**
 * The payment costs route (request 83). Only a signed-in administrator reads it: anyone signed out is refused (401), and anyone else
 * (403) before the month is read. A month that is not `YYYY-MM` is refused (400), and so is a currency that is not one of the list
 * (400); the currency is euros when none is given (request 87).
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

  app.get<{ Querystring: { month: string; currency?: string } }>(
    '/admin/payment-costs',
    { schema: { querystring: monthSchema }, preValidation: administrator },
    async (request, reply) =>
      reply.code(200).send(await paymentCosts.of(request.query.month, currencyOfQuery(request.query.currency))),
  );
}
