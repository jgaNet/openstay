import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { CardFees } from './card-fees';

const countriesBody = {
  type: 'object',
  required: ['countries'],
  properties: { countries: { type: 'array', items: { type: 'string' } } },
} as const;

/**
 * The card fee routes (request 90). Only a signed-in administrator reads or sets the countries the card fee is passed on in: anyone
 * signed out is refused (401), and anyone else (403) before the body is read. Setting the list replaces it, and is in the audit log.
 */
export async function cardFeeRoutes(
  app: FastifyInstance,
  { accounts, administrators, cardFees }: { accounts: Accounts; administrators: Administrators; cardFees: CardFees },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get('/admin/fee-pass-through', { preValidation: administrator }, async (_request, reply) => {
    return reply.code(200).send({ countries: await cardFees.passedOn() });
  });

  app.put<{ Body: { countries: unknown[] } }>(
    '/admin/fee-pass-through',
    { schema: { body: countriesBody }, preValidation: administrator },
    async (request, reply) => {
      const countries = await cardFees.set(request.account!.id, request.body.countries);
      return reply.code(200).send({ countries });
    },
  );
}
