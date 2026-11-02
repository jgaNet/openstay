import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors } from '../errors';
import { NightRange } from '../listings/calendar';
import { HostDashboard } from './dashboard';

const rangeSchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

/**
 * The host dashboard routes. Only a signed-in host reads them, and each host reads its own listings only: the bookings
 * of all of them over a range of nights, and the occupancy of each.
 */
export async function hostRoutes(
  app: FastifyInstance,
  { accounts, dashboard }: { accounts: Accounts; dashboard: HostDashboard },
) {
  app.setErrorHandler(answerErrors);

  const host = [requireAccount(accounts), requireRole('host')];

  app.get<{ Querystring: NightRange }>(
    '/hosts/me/bookings',
    { schema: { querystring: rangeSchema }, preValidation: host },
    async (request, reply) => {
      return reply.code(200).send(dashboard.bookingsBetween(request.account!.id, request.query));
    },
  );

  app.get<{ Querystring: NightRange }>(
    '/hosts/me/occupancy',
    { schema: { querystring: rangeSchema }, preValidation: host },
    async (request, reply) => {
      return reply.code(200).send(dashboard.occupancy(request.account!.id, request.query));
    },
  );
}
