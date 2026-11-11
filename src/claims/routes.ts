import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { MAX_NOTE } from '../moderation/moderation';
import { CLAIM_OUTCOMES, Claims, ClaimOutcome, MAX_CLAIM_TEXT } from './claims';

const openSchema = {
  type: 'object',
  required: ['amount', 'description'],
  properties: {
    amount: { type: 'integer', minimum: 1 },
    description: { type: 'string', minLength: 1, maxLength: MAX_CLAIM_TEXT },
  },
} as const;

const answerSchema = {
  type: 'object',
  required: ['text'],
  properties: {
    text: { type: 'string', minLength: 1, maxLength: MAX_CLAIM_TEXT },
  },
} as const;

const decideSchema = {
  type: 'object',
  required: ['outcome', 'note'],
  properties: {
    outcome: { type: 'string', enum: [...CLAIM_OUTCOMES] },
    note: { type: 'string', minLength: 1, maxLength: MAX_NOTE },
    amount: { type: 'integer', minimum: 1 },
  },
} as const;

/**
 * The claim routes (request 71). Any signed-in account opens a claim on a stay it is a party to (its traveller, or its host side), and
 * the other side answers it; the traveller, the host side, and the viewers of the organisation read the claims of a stay, and the
 * administrators read any. An administrator decides a claim (with an `amount` for a traveller's claim decided for the traveller, request
 * 72), and lists the claims waiting for a decision, the oldest first. Anyone
 * signed out is refused (401); an administrator route is refused (403) to anyone else before its body is read.
 */
export async function claimRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    claims,
    afterChange,
  }: { accounts: Accounts; administrators: Administrators; claims: Claims; afterChange: () => void },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);
  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.post<{ Params: { id: string }; Body: { amount: number; description: string } }>(
    '/bookings/:id/claims',
    { schema: { body: openSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await claims.open(request.params.id, request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.get<{ Params: { id: string } }>('/bookings/:id/claims', { preValidation: signedIn }, async (request, reply) => {
    const isAdministrator = administrators.includes(request.account!);
    return reply.code(200).send(await claims.ofBooking(request.params.id, request.account!.id, isAdministrator));
  });

  app.post<{ Params: { id: string }; Body: { text: string } }>(
    '/claims/:id/answer',
    { schema: { body: answerSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await claims.answer(request.params.id, request.account!.id, request.body.text));
    },
  );

  app.get<{ Params: { id: string } }>('/claims/:id', { preValidation: signedIn }, async (request, reply) => {
    const isAdministrator = administrators.includes(request.account!);
    return reply.code(200).send(await claims.get(request.params.id, request.account!.id, isAdministrator));
  });

  app.post<{ Params: { id: string }; Body: { outcome: ClaimOutcome; note: string; amount?: number } }>(
    '/admin/claims/:id/decide',
    { schema: { body: decideSchema }, preValidation: administrator },
    async (request, reply) => {
      const { outcome, note, amount } = request.body;
      const decided = await claims.decide(request.params.id, request.account!.id, outcome, note, amount);
      // A refund the decision opens is asked of the provider at once, without waiting for the next run of the background work.
      afterChange();
      return reply.code(200).send(decided);
    },
  );

  app.get('/admin/claims', { preValidation: administrator }, async (_request, reply) => {
    return reply.code(200).send(await claims.waiting());
  });
}
