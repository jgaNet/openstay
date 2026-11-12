import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Listings } from '../listings/listings';
import { NightCaps } from './night-cap';

const cityParams = {
  type: 'object',
  required: ['city'],
  properties: { city: { type: 'string' } },
} as const;

const capBody = {
  type: 'object',
  required: ['nights'],
  properties: { nights: { type: ['number', 'null'] } },
} as const;

const yearQuery = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string', pattern: '^[0-9]{4}$' } },
} as const;

/**
 * The night cap routes (request 93). Only a signed-in administrator sets or reads a city's cap: anyone signed out is refused (401),
 * and anyone else (403) before the body is read. The city is named in any case. A cap is set with `nights`, or lifted with `null`,
 * and each set is in the audit log. The host side of a listing (its host and the members of its organisation) reads how many nights
 * its confirmed bookings take in a year, and its city's cap; anyone else who may not see the listing gets a 404, and a signed-in
 * account with no standing on it a 403.
 */
export async function nightCapRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    listings,
    caps,
  }: { accounts: Accounts; administrators: Administrators; listings: Listings; caps: NightCaps },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = [requireAccount(accounts)];
  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.put<{ Params: { city: string }; Body: { nights: number | null } }>(
    '/admin/cities/:city/night-cap',
    { schema: { params: cityParams, body: capBody }, preValidation: administrator },
    async (request, reply) => {
      const nights = await caps.set(request.account!.id, request.params.city, request.body.nights);
      return reply.code(200).send({ nights });
    },
  );

  app.get<{ Params: { city: string } }>(
    '/admin/cities/:city/night-cap',
    { schema: { params: cityParams }, preValidation: administrator },
    async (request, reply) => reply.code(200).send({ nights: await caps.capOf(request.params.city) }),
  );

  app.get<{ Params: { id: string }; Querystring: { year: string } }>(
    '/listings/:id/nights-booked',
    { schema: { querystring: yearQuery }, preValidation: signedIn },
    async (request, reply) => {
      const listing = await listings.readableBy(request.params.id, request.account!.id);
      const year = Number(request.query.year);
      const { nights, cap } = await caps.nightsBooked(listing.id, listing.city, year);
      return reply.code(200).send({ year, nights, cap });
    },
  );
}
