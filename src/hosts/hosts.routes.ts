import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Account, AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import type { BookingStore } from '../bookings/booking-store';
import { seenBy } from '../bookings/bookings.routes';
import { describeNights } from '../listings/calendar';
import type { Listing } from '../listings/listing';
import type { ListingStore } from '../listings/listing-store';
import { isProblem, isRecord, Problem } from '../listings/listing-description';
import { changeableHostedListingOf } from '../listings/listings.routes';
import { describeSeason } from '../listings/seasonal-prices';
import { describeListingIds } from './bulk-calendar';
import type { PaymentStore } from '../payments/payment-store';
import { occupancyOf } from './occupancy';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const HOSTS_ONLY: Problem = { status: 403, error: 'only a host can do this' };
const BODY_IS_NOT_OBJECT: Problem = { status: 400, error: 'the body must be a JSON object' };
const NIGHT_BOOKED: Problem = { status: 409, error: 'a booked night cannot be blocked' };
const NIGHT_HELD: Problem = { status: 409, error: 'a held night cannot be blocked' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/** Orders listings by id, by code unit, so that the order does not depend on how they were read. */
function byId(a: Listing, b: Listing): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The first of `ids` that `account` may not change, as its problem, in the order given; undefined when it may change every
 * one. Called inside a write transaction, before anything is written.
 */
async function firstRefusal(
  listings: ListingStore,
  account: Account,
  ids: readonly string[],
): Promise<Problem | undefined> {
  for (const id of ids) {
    const found = await changeableHostedListingOf(listings, account, id);
    if (isProblem(found)) {
      return found;
    }
  }
  return undefined;
}

/**
 * Registers the host's dashboard routes on `api`, which is already under the API prefix. Both are for hosts only, and
 * show the host's own listings and bookings, whatever their status. The bulk routes change the host's own listings only:
 * a manager of an organisation changes its listings through their own routes, not these.
 */
export function registerHostRoutes(
  api: FastifyInstance,
  bookings: BookingStore,
  listings: ListingStore,
  accounts: AccountStore,
  payments: PaymentStore,
): void {
  // The requested and confirmed bookings whose stay shares a night with the range, in the order the store gives them.
  // Each is seen as its host sees a booking, so the contact of a confirmed stay is there.
  api.get<{ Querystring: Record<string, unknown> }>('/hosts/me/bookings', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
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
    const found = await bookings.listForHost(account.id, range.from, range.to);
    return reply
      .code(200)
      .send(await Promise.all(found.map(booking => seenBy(booking, account, accounts, payments, bookings))));
  });

  // Each listing the host hosts, whatever its status, by id: how many of the range's nights it could be booked, how many
  // confirmed bookings take, and the occupancy between the two.
  api.get<{ Querystring: Record<string, unknown> }>('/hosts/me/occupancy', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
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
    const rows: ReturnType<typeof occupancyOf>[] = [];
    for (const listing of (await listings.listByHost(account.id)).sort(byId)) {
      const { blocked, booked } = await listings.nightCountsOf(listing.id, range.from, range.to);
      rows.push(occupancyOf(listing.id, range.nights.length, blocked, booked));
    }
    return reply.code(200).send(rows);
  });

  // Bulk blocking: the nights from `from` up to the night before `to` are blocked in each listing named, in one request.
  // All or nothing: when one of them is not the host's, does not exist, is archived, or has a night booked or held, none
  // changes. Checked and written in one write transaction, so a booking of the same nights cannot slip in between.
  api.post('/hosts/me/block', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    if (!isRecord(request.body)) {
      return fail(reply, BODY_IS_NOT_OBJECT);
    }
    const ids = describeListingIds(request.body.listingIds);
    if (isProblem(ids)) {
      return fail(reply, ids);
    }
    const range = describeNights(request.body.from, request.body.to);
    if (isProblem(range)) {
      return fail(reply, range);
    }
    const outcome = await listings.transaction(
      async (): Promise<Problem | 'blocked' | 'booked' | 'held'> =>
        (await firstRefusal(listings, account, ids)) ?? listings.blockNightsIn(ids, range.nights),
    );
    if (isProblem(outcome)) {
      return fail(reply, outcome);
    }
    if (outcome !== 'blocked') {
      return fail(reply, outcome === 'booked' ? NIGHT_BOOKED : NIGHT_HELD);
    }
    return reply.code(204).send();
  });

  // Bulk seasons: the nightly price of each night from `from` up to the night before `to` is set in each listing named,
  // as `POST /listings/:id/seasonal-prices` sets it in one. All or nothing, as for blocking.
  api.post('/hosts/me/seasonal-prices', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    if (!isRecord(request.body)) {
      return fail(reply, BODY_IS_NOT_OBJECT);
    }
    const season = describeSeason(request.body);
    if (isProblem(season)) {
      return fail(reply, season);
    }
    const ids = describeListingIds(request.body.listingIds);
    if (isProblem(ids)) {
      return fail(reply, ids);
    }
    const refusal = await listings.transaction(async (): Promise<Problem | undefined> => {
      const first = await firstRefusal(listings, account, ids);
      if (first) {
        return first;
      }
      await listings.setSeasonalPricesIn(ids, season.range.nights, season.nightlyPrice);
      return undefined;
    });
    if (refusal) {
      return fail(reply, refusal);
    }
    return reply.code(204).send();
  });
}
