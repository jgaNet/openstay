import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { Refusal, answerErrors } from '../errors';
import { MAX_NOTE, ModerationQueue, ReportOutcome } from './moderation';

/** A note closing a report: 1 to 500 characters, said as written. */
const noteSchema = {
  type: 'object',
  required: ['note'],
  properties: {
    note: { type: 'string', minLength: 1, maxLength: MAX_NOTE },
  },
} as const;

/**
 * The moderation routes (request 64). Only a signed-in administrator uses them: anyone signed out is refused (401), and anyone
 * else is refused (403) before the request is read.
 */
export async function moderationRoutes(
  app: FastifyInstance,
  { accounts, administrators, queue }: { accounts: Accounts; administrators: Administrators; queue: ModerationQueue },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get('/admin/reports', { preValidation: administrator }, async (_request, reply) => {
    return reply.code(200).send(await queue.open());
  });

  app.get<{ Params: { id: string } }>(
    '/admin/reports/:id',
    { preValidation: administrator },
    async (request, reply) => {
      const report = await queue.get(request.params.id);
      if (report === undefined) {
        throw new Refusal(404, 'there is no such report');
      }
      return reply.code(200).send(report);
    },
  );

  for (const [action, outcome] of [
    ['dismiss', 'dismissed'],
    ['uphold', 'upheld'],
  ] as const satisfies ReadonlyArray<readonly [string, ReportOutcome]>) {
    app.post<{ Params: { id: string }; Body: { note: string } }>(
      `/admin/reports/:id/${action}`,
      { schema: { body: noteSchema }, preValidation: administrator },
      async (request, reply) => {
        const report = await queue.close(request.params.id, request.account!.id, outcome, request.body.note);
        return reply.code(200).send(report);
      },
    );
  }
}
