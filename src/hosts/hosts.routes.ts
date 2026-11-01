import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import type { BookingStore } from '../bookings/booking-store';
import { seenBy } from '../bookings/bookings.routes';
import { describeNights } from '../listings/calendar';
import type { Listing } from '../listings/listing';
import type { ListingStore } from '../listings/listing-store';
import { isProblem, Problem } from '../listings/listing-description';
import { occupancyOf } from './occupancy';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const HOSTS_ONLY: Problem = { status: 403, error: 'only a host can do this' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/** Orders listings by id, by code unit, so that the order does not depend on how they were read. */
function byId(a: Listing, b: Listing): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Registers the host's dashboard routes on `api`, which is already under the API prefix. Both are for hosts only, and
 * show the host's own listings and bookings, whatever their status.
 */
export function registerHostRoutes(
  api: FastifyInstance,
  bookings: BookingStore,
  listings: ListingStore,
  accounts: AccountStore,
): void {
  // The requested and confirmed bookings whose stay shares a night with the range, in the order the store gives them.
  // Each is seen as its host sees a booking, so the contact of a confirmed stay is there.
  api.get<{ Querystring: Record<string, unknown> }>('/hosts/me/bookings', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    const range = describeNights(request.query.from, request.query.to);
    if (isProblem(range)) {
      return fail(reply, range);
    }
    const found = bookings.listForHost(account.id, range.from, range.to);
    return reply.code(200).send(found.map(booking => seenBy(booking, account, accounts)));
  });

  // Each listing the host hosts, whatever its status, by id: how many of the range's nights it could be booked, how many
  // confirmed bookings take, and the occupancy between the two.
  api.get<{ Querystring: Record<string, unknown> }>('/hosts/me/occupancy', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    const range = describeNights(request.query.from, request.query.to);
    if (isProblem(range)) {
      return fail(reply, range);
    }
    const rows = listings
      .listByHost(account.id)
      .sort(byId)
      .map(listing => {
        const { blocked, booked } = listings.nightCountsOf(listing.id, range.from, range.to);
        return occupancyOf(listing.id, range.nights.length, blocked, booked);
      });
    return reply.code(200).send(rows);
  });
}
