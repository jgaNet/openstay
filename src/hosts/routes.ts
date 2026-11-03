import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { Bookings } from '../bookings/bookings';
import { Listings } from '../listings/listings';
import { Dashboard } from './dashboard';
import type { HostEarnings } from './earnings';
import type { HostStatement } from './statement';
import type { HostTouristTax } from './tourist-tax';

export function registerHostRoutes(
  server: FastifyInstance,
  accounts: Accounts,
  bookings: Bookings,
  dashboard: Dashboard,
  listings: Listings,
  statement: HostStatement,
  touristTax: HostTouristTax,
  earnings: HostEarnings,
): void {
  const signIn = (authorization: string | undefined) =>
    signedInAccount(accounts, authorization, 'sign in to see your dashboard');

  // Blocks the nights of a range in several listings at once: all of them, or none. See `Listings.blockNightsAcross`.
  server.post('/hosts/me/block', async (request, reply) => {
    const actor = await signIn(request.headers.authorization);
    return reply.code(200).send(await listings.blockNightsAcross(actor, request.body));
  });

  // Sets a season on a range of nights in several listings at once: all of them, or none.
  server.post('/hosts/me/seasonal-prices', async (request, reply) => {
    const actor = await signIn(request.headers.authorization);
    return reply.code(200).send(await listings.setSeasonsAcross(actor, request.body));
  });

  server.get('/hosts/me/bookings', async (request, reply) => {
    const actor = await signIn(request.headers.authorization);
    return reply.code(200).send(await bookings.listForHost(actor, request.query as Record<string, unknown>));
  });

  server.get('/hosts/me/occupancy', async (request, reply) => {
    const actor = await signIn(request.headers.authorization);
    return reply.code(200).send(await dashboard.occupancy(actor, request.query as Record<string, unknown>));
  });

  // Every movement of money of the host's bookings over a range of dates, the oldest first, and the balance. See `HostStatement`.
  server.get('/hosts/me/statement', async (request, reply) => {
    const actor = await signIn(request.headers.authorization);
    return reply.code(200).send(await statement.read(actor, request.query as Record<string, unknown>));
  });

  // What a host was charged, paid in fees, refunded and paid out in each month of a year (`year=YYYY`). See `HostEarnings`.
  server.get('/hosts/me/earnings', async (request, reply) => {
    const actor = await signIn(request.headers.authorization);
    return reply.code(200).send(await earnings.byMonth(actor, request.query as Record<string, unknown>));
  });

  // The tourist tax a host collected in each city over a month (`month=YYYY-MM`), by check-in. See `HostTouristTax`.
  server.get('/hosts/me/tourist-tax', async (request, reply) => {
    const actor = await signIn(request.headers.authorization);
    return reply.code(200).send(await touristTax.collected(actor, request.query as Record<string, unknown>));
  });
}
