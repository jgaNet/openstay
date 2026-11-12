import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { MAX_PAUSE_REASON, PayoutPause } from './payout-pause';

const pauseSchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string', minLength: 1, maxLength: MAX_PAUSE_REASON } },
} as const;

/**
 * The payout pause routes (request 100). Only a signed-in administrator uses them: anyone signed out is refused (401), and anyone
 * else (403) before the body is read. Pausing and resuming answer the pause as it stands after the change; reading it changes
 * nothing.
 */
export async function payoutPauseRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    pauses,
    afterChange,
  }: { accounts: Accounts; administrators: Administrators; pauses: PayoutPause; afterChange: () => void },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.post<{ Body: { reason: string } }>(
    '/admin/payouts/pause',
    { schema: { body: pauseSchema }, preValidation: administrator },
    async (request, reply) => reply.code(200).send(await pauses.pause(request.account!.id, request.body.reason)),
  );

  app.post('/admin/payouts/resume', { preValidation: administrator }, async (request, reply) => {
    const status = await pauses.resume(request.account!.id);
    // What came due during the pause is paid now, rather than at the next run.
    afterChange();
    return reply.code(200).send(status);
  });

  app.get('/admin/payouts/status', { preValidation: administrator }, async (_request, reply) =>
    reply.code(200).send(await pauses.status()),
  );
}
