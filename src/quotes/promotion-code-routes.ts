import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { PromotionCodes } from './promotion-codes';

const promotionCodeSchema = {
  type: 'object',
  required: ['code', 'percent', 'uses'],
  properties: { code: { type: 'string' }, percent: { type: 'integer' }, uses: { type: 'integer' } },
} as const;

/**
 * The promotion code routes. Only the host of a listing, or a manager of its organisation, gives and reads its codes;
 * anyone else who may see the listing is refused, and so is anyone who may not.
 */
export async function promotionCodeRoutes(
  app: FastifyInstance,
  { accounts, promotionCodes }: { accounts: Accounts; promotionCodes: PromotionCodes },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  // The code is given with its percentage and its uses; it is kept in capitals, and a listing has each code once.
  app.post<{ Params: { id: string }; Body: { code: string; percent: number; uses: number } }>(
    '/listings/:id/codes',
    { schema: { body: promotionCodeSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await promotionCodes.create(request.account!.id, request.params.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  // The codes of a listing in the order they were given, each with the uses left.
  app.get<{ Params: { id: string } }>('/listings/:id/codes', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await promotionCodes.list(request.account!.id, request.params.id));
  });
}
