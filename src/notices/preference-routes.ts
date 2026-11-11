import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { NoticePreferenceStore } from './preferences';

/**
 * The notice preference routes (request 75). A signed-in account reads its own preferences, and changes the kinds it names; anyone
 * signed out is refused (401). A change that is refused (422) changes nothing.
 */
export async function noticePreferenceRoutes(
  app: FastifyInstance,
  { accounts, preferences }: { accounts: Accounts; preferences: NoticePreferenceStore },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.get('/accounts/me/notices', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await preferences.of(request.account!.id));
  });

  app.put<{ Body: Record<string, unknown> }>(
    '/accounts/me/notices',
    { schema: { body: { type: 'object' } }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await preferences.change(request.account!.id, request.body));
    },
  );
}
