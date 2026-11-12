import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { CityTouristTaxes, CityTouristTaxInput } from './city-tourist-tax';

const cityParams = {
  type: 'object',
  required: ['city'],
  properties: { city: { type: 'string' } },
} as const;

const ruleBody = {
  type: 'object',
  required: ['kind'],
  properties: {
    kind: { type: 'string' },
    amount: { type: 'integer' },
    percent: { type: 'integer' },
    capPerGuestNight: { type: 'integer' },
    childrenUnder: { type: ['integer', 'null'] },
    from: { type: 'string' },
  },
} as const;

/**
 * The city tourist tax routes (requests 91 and 92). Only a signed-in administrator sets or reads a city's rules: anyone signed out is
 * refused (401), and anyone else (403) before the body is read. The city is named in any case. A rule is set from its `from` date
 * (today when not given), and setting a rule again from the same date replaces it; each set is in the audit log. The rules are read
 * in the order of `from`.
 */
export async function cityTouristTaxRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    cityTaxes,
  }: { accounts: Accounts; administrators: Administrators; cityTaxes: CityTouristTaxes },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.put<{ Params: { city: string }; Body: CityTouristTaxInput }>(
    '/admin/cities/:city/tourist-tax',
    { schema: { params: cityParams, body: ruleBody }, preValidation: administrator },
    async (request, reply) => {
      const { rule } = await cityTaxes.set(request.account!.id, request.params.city, request.body);
      return reply.code(200).send(rule);
    },
  );

  app.get<{ Params: { city: string } }>(
    '/admin/cities/:city/tourist-tax',
    { schema: { params: cityParams }, preValidation: administrator },
    async (request, reply) => {
      const rules = await cityTaxes.rulesOf(request.params.city);
      return reply.code(200).send(rules.map(({ from, rule }) => ({ from, ...rule })));
    },
  );
}
