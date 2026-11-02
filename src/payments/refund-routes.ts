import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import type { Bookings } from '../bookings/bookings';
import { answerErrors, Refusal } from '../errors';
import type { Refunds } from './refunds';

const refundSchema = {
  type: 'object',
  required: ['amount', 'reason'],
  properties: {
    amount: { type: 'integer', minimum: 1 },
    reason: { type: 'string', minLength: 1, maxLength: 200 },
  },
} as const;

/**
 * The refund routes of a booking. The host of its listing, or a manager of its organisation, refunds a paid booking, whatever its
 * status: any amount of at least 1 cent, with a reason of 1 to 200 characters (spaces alone are no reason). A refund is refused
 * (409) when the refunds of the booking would come to more than was paid, and a viewer or a traveller refunds nothing (403). The
 * refund is asked of the provider in the background, and `afterChange` is called so that happens without waiting for its next
 * time. Its traveller, its host, and anyone who may read the booking, list its refunds, oldest first.
 */
export async function refundRoutes(
  app: FastifyInstance,
  {
    accounts,
    bookings,
    refunds,
    afterChange,
  }: {
    accounts: Accounts;
    bookings: Bookings;
    refunds: Refunds;
    afterChange: () => void;
  },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post<{ Params: { id: string }; Body: { amount: number; reason: string } }>(
    '/bookings/:id/refunds',
    { schema: { body: refundSchema }, preValidation: signedIn },
    async (request, reply) => {
      const accountId = request.account!.id;
      const booking = await bookings.visible(request.params.id, accountId);
      if (!(await bookings.decides(booking, accountId))) {
        throw new Refusal(403, 'only the host or a manager of the listing refunds a booking');
      }
      const { amount, reason } = request.body;
      if (reason.trim() === '') {
        throw new Refusal(400, 'the reason is from 1 to 200 characters');
      }
      const id = await refunds.hostRefund(request.params.id, amount, reason, accountId);
      afterChange();
      return reply.code(201).send({ id });
    },
  );

  app.get<{ Params: { id: string } }>('/bookings/:id/refunds', { preValidation: signedIn }, async (request, reply) => {
    await bookings.visible(request.params.id, request.account!.id);
    return reply.code(200).send(await refunds.listOf(request.params.id));
  });
}
