import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { MAX_RUNNING_COSTS, Transparency } from './transparency';

const monthParams = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' } },
} as const;

const runningCostsBody = {
  type: 'object',
  required: ['amount'],
  properties: { amount: { type: 'integer', minimum: 0, maximum: MAX_RUNNING_COSTS } },
} as const;

/**
 * The transparency routes (request 82). Anyone reads a month's indicators, signed in or not, and a month that is not `YYYY-MM` is
 * refused (400). Only a signed-in administrator enters running costs: anyone signed out is refused (401), and anyone else (403)
 * before the body is read.
 */
export async function transparencyRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    transparency,
  }: { accounts: Accounts; administrators: Administrators; transparency: Transparency },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.put<{ Params: { month: string }; Body: { amount: number } }>(
    '/admin/running-costs/:month',
    { schema: { params: monthParams, body: runningCostsBody }, preValidation: administrator },
    async (request, reply) => {
      const amount = await transparency.setRunningCosts(request.params.month, request.account!.id, request.body.amount);
      return reply.code(200).send({ month: request.params.month, runningCosts: amount });
    },
  );

  app.get<{ Querystring: { month: string } }>(
    '/transparency',
    { schema: { querystring: monthParams } },
    async (request, reply) => reply.code(200).send(await transparency.indicatorsOf(request.query.month)),
  );
}
