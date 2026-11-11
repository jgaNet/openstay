import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { cityKey } from './listings';
import { CityRegistrationRule, CityRegistrations } from './registration';

const cityParams = {
  type: 'object',
  required: ['city'],
  properties: { city: { type: 'string' } },
} as const;

const ruleSchema = {
  type: 'object',
  required: ['required', 'pattern'],
  properties: {
    required: { type: 'boolean' },
    pattern: { type: ['string', 'null'] },
  },
} as const;

/**
 * The registration number rules of the cities (request 79). Anyone reads a city's rule, signed in or not, by the city's name in any
 * case. Only a signed-in administrator sets one: anyone signed out is refused (401), and anyone else (403) before the body is read.
 */
export async function cityRegistrationRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    registrations,
  }: { accounts: Accounts; administrators: Administrators; registrations: CityRegistrations },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.put<{ Params: { city: string }; Body: CityRegistrationRule }>(
    '/admin/cities/:city/registration',
    { schema: { params: cityParams, body: ruleSchema }, preValidation: administrator },
    async (request, reply) => {
      const rule = await registrations.set(cityKey(request.params.city), request.account!.id, request.body);
      return reply.code(200).send(rule);
    },
  );

  app.get<{ Params: { city: string } }>(
    '/cities/:city/registration',
    { schema: { params: cityParams } },
    async (request, reply) => reply.code(200).send(await registrations.rule(cityKey(request.params.city))),
  );
}
