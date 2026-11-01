import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { Bookings } from '../bookings/bookings';
import { Dashboard } from './dashboard';

export function registerHostRoutes(
  server: FastifyInstance,
  accounts: Accounts,
  bookings: Bookings,
  dashboard: Dashboard,
): void {
  const signIn = (authorization: string | undefined) =>
    signedInAccount(accounts, authorization, 'sign in to see your dashboard');

  server.get('/hosts/me/bookings', async (request, reply) => {
    const actor = signIn(request.headers.authorization);
    return reply.code(200).send(bookings.listForHost(actor, request.query as Record<string, unknown>));
  });

  server.get('/hosts/me/occupancy', async (request, reply) => {
    const actor = signIn(request.headers.authorization);
    return reply.code(200).send(dashboard.occupancy(actor, request.query as Record<string, unknown>));
  });
}
