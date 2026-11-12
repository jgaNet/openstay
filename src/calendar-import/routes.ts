import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { CalendarConflicts } from './conflicts';
import { ImportedCalendars } from './imported-calendars';

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/**
 * The imported calendars of a listing (request 96). Its host or a manager of its organisation gives the list of addresses, which
 * replaces the one before; its host and the managers and viewers of its organisation read it. Both answer the list as it stands.
 * The conflicts of those calendars (request 97) are read the same way, by the same people, and nobody else.
 */
export async function calendarImportRoutes(
  app: FastifyInstance,
  { accounts, imported, conflicts }: { accounts: Accounts; imported: ImportedCalendars; conflicts: CalendarConflicts },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = [requireAccount(accounts)];

  app.put<{ Params: { id: string }; Body: { urls: unknown } }>(
    '/listings/:id/imported-calendars',
    {
      schema: { params: idParams, body: { type: 'object', required: ['urls'], properties: { urls: {} } } },
      preValidation: signedIn,
    },
    async (request, reply) => {
      return reply.code(200).send(await imported.replace(request.params.id, request.account!.id, request.body.urls));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/listings/:id/imported-calendars',
    { schema: { params: idParams }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await imported.of(request.params.id, request.account!.id));
    },
  );

  // The conflicts of the listing's imported calendars, as they are now (request 97).
  app.get<{ Params: { id: string } }>(
    '/listings/:id/calendar-conflicts',
    { schema: { params: idParams }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await conflicts.of(request.params.id, request.account!.id));
    },
  );
}
