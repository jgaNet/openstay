import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { BASE, Rates, ratesJson } from './rates';

const ratesBody = {
  type: 'object',
  required: ['base', 'rates'],
  properties: { base: { type: 'string' }, rates: { type: 'object' } },
} as const;

/**
 * The rates routes (request 88). Anyone reads the rates, signed in or not: `{ base: "EUR", rates }`, `rates` empty until an
 * administrator sets them. Only a signed-in administrator sets them: anyone signed out is refused (401), and anyone else (403)
 * before the body is read.
 */
export async function rateRoutes(
  app: FastifyInstance,
  { accounts, administrators, rates }: { accounts: Accounts; administrators: Administrators; rates: Rates },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get('/rates', async (_request, reply) => {
    return reply.code(200).send({ base: BASE, rates: ratesJson(await rates.current()) });
  });

  app.put<{ Body: { base: string; rates: Record<string, unknown> } }>(
    '/admin/rates',
    { schema: { body: ratesBody }, preValidation: administrator },
    async (request, reply) => {
      const set = await rates.set(request.account!.id, request.body.base, request.body.rates);
      return reply.code(200).send({ base: BASE, rates: ratesJson(set) });
    },
  );
}
