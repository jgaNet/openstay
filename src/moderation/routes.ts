import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { Refusal, answerErrors } from '../errors';
import { Listings } from '../listings/listings';
import { MAX_NOTE, ModerationQueue } from './moderation';
import { Upholding } from './upholding';

/** A note closing a report: 1 to 500 characters, said as written. */
const noteSchema = {
  type: 'object',
  required: ['note'],
  properties: {
    note: { type: 'string', minLength: 1, maxLength: MAX_NOTE },
  },
} as const;

/**
 * The moderation routes (requests 64 and 65). Only a signed-in administrator uses them: anyone signed out is refused (401), and
 * anyone else is refused (403) before the request is read.
 */
export async function moderationRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    queue,
    upholding,
    listings,
  }: {
    accounts: Accounts;
    administrators: Administrators;
    queue: ModerationQueue;
    upholding: Upholding;
    listings: Listings;
  },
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

  app.post<{ Params: { id: string }; Body: { note: string } }>(
    '/admin/reports/:id/dismiss',
    { schema: { body: noteSchema }, preValidation: administrator },
    async (request, reply) => {
      const report = await queue.close(request.params.id, request.account!.id, 'dismissed', request.body.note);
      return reply.code(200).send(report);
    },
  );

  // Upholding changes what the report is about (request 65): a listing is suspended by moderation.
  app.post<{ Params: { id: string }; Body: { note: string } }>(
    '/admin/reports/:id/uphold',
    { schema: { body: noteSchema }, preValidation: administrator },
    async (request, reply) => {
      const report = await upholding.uphold(request.params.id, request.account!.id, request.body.note);
      return reply.code(200).send(report);
    },
  );

  // Reinstating a listing suspended by moderation publishes it again (request 65).
  app.post<{ Params: { id: string }; Body: { note: string } }>(
    '/admin/listings/:id/reinstate',
    { schema: { body: noteSchema }, preValidation: administrator },
    async (request, reply) => {
      const listing = await listings.reinstate(request.params.id, request.account!.id, request.body.note);
      return reply.code(200).send(listing);
    },
  );
}
