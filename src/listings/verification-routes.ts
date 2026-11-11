import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Verification } from './verification';

/** The most characters a verification's note may have (request 70). */
const MAX_NOTE = 500;

/** A note saying what was checked: 1 to 500 characters, said as written. */
const noteSchema = {
  type: 'object',
  required: ['note'],
  properties: {
    note: { type: 'string', minLength: 1, maxLength: MAX_NOTE },
  },
} as const;

/**
 * The listing verification route (request 70). Only a signed-in administrator verifies a listing: anyone signed out is refused (401),
 * and anyone else is refused (403) before the body is read.
 */
export async function verificationRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    verification,
  }: { accounts: Accounts; administrators: Administrators; verification: Verification },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.post<{ Params: { id: string }; Body: { note: string } }>(
    '/admin/listings/:id/verify',
    { schema: { body: noteSchema }, preValidation: administrator },
    async (request, reply) => {
      const listing = await verification.verify(request.params.id, request.account!.id, request.body.note);
      return reply.code(200).send(listing);
    },
  );
}
