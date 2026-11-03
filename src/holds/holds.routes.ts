import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { todayUtc } from '../listings/dates';
import { isProblem, Problem } from '../listings/listing-description';
import type { ListingStore } from '../listings/listing-store';
import { describeQuoteRequest } from '../quotes/quote-request';
import { listingForStay, refuseStay } from '../quotes/stay-terms';
import type { HoldStore } from './hold-store';

/** The most stays one traveller holds at a time. */
export const MAX_HOLDS = 3;

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const NO_SUCH_HOLD: Problem = { status: 404, error: 'there is no such hold' };
const TOO_MANY_HOLDS: Problem = { status: 409, error: `a traveller holds at most ${MAX_HOLDS} stays at a time` };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the hold routes on `api`, which is already under the API prefix. A hold takes the nights of a stay for
 * `holdTtlSeconds` seconds, and is refused for everything a quote for the same stay would be refused. Only its traveller
 * sees it, or ends it; anyone else is told there is no such hold.
 */
export function registerHoldRoutes(
  api: FastifyInstance,
  holds: HoldStore,
  listings: ListingStore,
  accounts: AccountStore,
  holdTtlSeconds: number,
): void {
  api.post('/holds', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const asked = describeQuoteRequest(request.body);
    if (isProblem(asked)) {
      return fail(reply, asked);
    }
    const listing = await listingForStay(listings, asked.listingId, account);
    if (isProblem(listing)) {
      return fail(reply, listing);
    }
    const { range, guests } = asked;
    const expiresAt = new Date(Date.now() + holdTtlSeconds * 1000).toISOString();
    // Checked and kept in one write transaction, so that two holds cannot both take the same nights, nor pass the limit.
    const outcome = await holds.transaction(async (): Promise<string | Problem> => {
      const refusal = refuseStay(
        listing,
        range,
        guests,
        todayUtc(),
        await listings.unavailableNights(listing.id, range.from, range.to, account.id),
      );
      if (refusal) {
        return refusal;
      }
      if ((await holds.countRunning(account.id)) >= MAX_HOLDS) {
        return TOO_MANY_HOLDS;
      }
      return holds.create(
        account.id,
        { listingId: listing.id, checkIn: range.from, checkOut: range.to, guests },
        expiresAt,
      );
    });
    if (isProblem(outcome)) {
      return fail(reply, outcome);
    }
    return reply.code(201).send({ id: outcome });
  });

  // Registered before any `/holds/:id` route, so that `mine` is not taken for an id.
  api.get('/holds/mine', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    return reply.code(200).send(await holds.listOf(account.id));
  });

  // Releasing a hold that is still running frees its nights at once. One that is not theirs, or already ended, is no
  // hold to release.
  api.post<{ Params: { id: string } }>('/holds/:id/release', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!(await holds.release(account.id, request.params.id))) {
      return fail(reply, NO_SUCH_HOLD);
    }
    return reply.code(204).send();
  });
}
