import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Donations, DonationInput, MAX_DONATION, MIN_DONATION } from './donations';

const donorsSchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' } },
} as const;

const giveSchema = {
  type: 'object',
  required: ['amount'],
  properties: {
    amount: { type: 'integer', minimum: MIN_DONATION, maximum: MAX_DONATION },
    bookingId: { type: ['string', 'null'] },
    public: { type: 'boolean' },
    name: { type: ['string', 'null'] },
  },
} as const;

/**
 * The donation routes (request 80). Only a signed-in account gives, and reads its own donations: a donation that is not the
 * caller's is a 404, as is one that does not exist. Anyone signed out is refused (401).
 */
export async function donationRoutes(
  app: FastifyInstance,
  { accounts, donations }: { accounts: Accounts; donations: Donations },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post<{ Body: DonationInput }>(
    '/donations',
    { schema: { body: giveSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await donations.give(request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  // A static path wins over `:id`, so `mine` is never read as a donation's id.
  app.get('/donations/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await donations.mine(request.account!.id));
  });

  app.get<{ Params: { id: string } }>('/donations/:id', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await donations.get(request.params.id, request.account!.id));
  });

  // The public donors of a month (request 81): anyone may read them, signed in or not. A donation ranks nothing, so no listing
  // or search reads donations at all.
  app.get<{ Querystring: { month: string } }>(
    '/donors',
    { schema: { querystring: donorsSchema } },
    async (request, reply) => {
      return reply.code(200).send(await donations.donorsOf(request.query.month));
    },
  );
}
