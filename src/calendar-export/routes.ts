import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { clockNow } from '../clock';
import { answerErrors, Refusal } from '../errors';
import { CalendarExport } from './calendar-export';
import { CalendarLinks } from './calendar-links';

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** The path, from the server's root, of a listing's calendar file for a secret. */
export function calendarPath(apiPrefix: string, secret: string): string {
  return `/${apiPrefix}/calendars/${secret}.ics`;
}

/**
 * The calendar routes (request 95). The host side of a listing (its host and the managers of its organisation) reads its secret
 * calendar address, or replaces it; anyone else, signed in or not, gets a 404 for the listing. The calendar file itself is read
 * without signing in, by whoever knows its address: a secret that is not, or no longer, a listing's is a 404.
 */
export async function calendarRoutes(
  app: FastifyInstance,
  {
    accounts,
    links,
    exporter,
    apiPrefix,
  }: { accounts: Accounts; links: CalendarLinks; exporter: CalendarExport; apiPrefix: string },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = [requireAccount(accounts)];

  app.get<{ Params: { id: string } }>(
    '/listings/:id/calendar-link',
    { schema: { params: idParams }, preValidation: signedIn },
    async (request, reply) => {
      const secret = await links.secretOf(request.params.id, request.account!.id);
      return reply.code(200).send({ url: calendarPath(apiPrefix, secret) });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/listings/:id/calendar-link/rotate',
    { schema: { params: idParams }, preValidation: signedIn },
    async (request, reply) => {
      const secret = await links.rotate(request.params.id, request.account!.id);
      return reply.code(200).send({ url: calendarPath(apiPrefix, secret) });
    },
  );

  app.get<{ Params: { name: string } }>('/calendars/:name', async (request, reply) => {
    const { name } = request.params;
    const listingId = name.endsWith('.ics') ? await links.listingOf(name.slice(0, -'.ics'.length)) : undefined;
    if (listingId === undefined) {
      throw new Refusal(404, 'there is no such calendar');
    }
    const file = await exporter.fileFor(listingId, clockNow());
    return reply.code(200).header('content-type', 'text/calendar').send(file);
  });
}
