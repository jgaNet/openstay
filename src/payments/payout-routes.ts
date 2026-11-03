import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors } from '../errors';
import type { Payouts } from './payouts';
import { PayoutSchedules, scheduleOf } from './payout-schedule';

const scheduleSchema = {
  type: 'object',
  required: ['schedule'],
  properties: { schedule: { type: 'string' }, weekday: { type: ['string', 'null'] } },
} as const;

/**
 * The payout routes. Only a signed-in host lists payouts, and reads only its own: the most recent first, each with the bookings it
 * pays, its amount and its status: `pending` until the provider has paid it, `paid` after, or `failed` when the provider could not
 * pay it. A host also chooses its payout schedule, daily or weekly on a weekday, and reads it back; it has no schedule until it
 * chooses one, and then it is paid daily.
 */
export async function payoutRoutes(
  app: FastifyInstance,
  { accounts, payouts, schedules }: { accounts: Accounts; payouts: Payouts; schedules: PayoutSchedules },
) {
  app.setErrorHandler(answerErrors);

  const host = [requireAccount(accounts), requireRole('host')];

  app.get('/hosts/me/payouts', { preValidation: host }, async (request, reply) => {
    return reply.code(200).send(await payouts.listOf(request.account!.id));
  });

  app.get('/hosts/me/payout-schedule', { preValidation: host }, async (request, reply) => {
    return reply.code(200).send(await schedules.forHost(request.account!.id));
  });

  app.put<{ Body: { schedule: string; weekday?: string | null } }>(
    '/hosts/me/payout-schedule',
    { schema: { body: scheduleSchema }, preValidation: host },
    async (request, reply) => {
      const chosen = scheduleOf(request.body);
      await schedules.setFor(request.account!.id, chosen);
      return reply.code(200).send(chosen);
    },
  );
}
