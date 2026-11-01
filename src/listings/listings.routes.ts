import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Account, AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { describeListing, isProblem, Problem } from './listing-description';
import { isEditable, LifecycleAction, statusAfter } from './listing-lifecycle';
import { describeSearch } from './listing-search';
import { Listing } from './listing';
import { ListingStore } from './listing-store';

const LIFECYCLE_ACTIONS: readonly LifecycleAction[] = ['publish', 'suspend', 'archive'];

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const HOSTS_ONLY: Problem = { status: 403, error: 'only a host can do this' };
const NOT_FOUND: Problem = { status: 404, error: 'there is no such listing' };
const NOT_THE_HOST: Problem = { status: 403, error: 'only the host of the listing can do this' };
const ARCHIVED: Problem = { status: 409, error: 'an archived listing cannot be changed' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/** The listing as its host sees it. A listing that is someone else's and not published does not exist for them. */
function ownedListing(listings: ListingStore, id: string, account: Account): Listing | Problem {
  const listing = listings.find(id);
  if (!listing) {
    return NOT_FOUND;
  }
  if (listing.hostId === account.id) {
    return listing;
  }
  return listing.status === 'published' ? NOT_THE_HOST : NOT_FOUND;
}

/** Whether `viewer` (undefined when nobody is signed in) may see the listing at all. */
function canSee(listing: Listing, viewer: Account | undefined): boolean {
  return listing.status === 'published' || listing.hostId === viewer?.id;
}

/** Registers the listing routes on `api`, which is already under the API prefix. */
export function registerListingRoutes(api: FastifyInstance, listings: ListingStore, accounts: AccountStore): void {
  // Anyone may search, signed in or not, so the Authorization header is not read here.
  api.get<{ Querystring: Record<string, unknown> }>('/listings', async (request, reply) => {
    const search = describeSearch(request.query);
    if (isProblem(search)) {
      return fail(reply, search);
    }
    return reply.code(200).send(listings.searchPublished(search.city, search.guests));
  });

  api.post('/listings', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    const description = describeListing(request.body);
    if (isProblem(description)) {
      return fail(reply, description);
    }
    return reply.code(201).send({ id: listings.create(account.id, description) });
  });

  // Registered before `/listings/:id` so that `mine` is not taken for an id.
  api.get('/listings/mine', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    return reply.code(200).send(listings.listByHost(account.id));
  });

  api.get<{ Params: { id: string } }>('/listings/:id', async (request, reply) => {
    // Nobody signed in is fine; a token that is presented but does not belong to an account is refused.
    const header = request.headers.authorization;
    const viewer = header === undefined ? undefined : accountOf(accounts, header);
    if (header !== undefined && !viewer) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const listing = listings.find(request.params.id);
    if (!listing || !canSee(listing, viewer)) {
      return fail(reply, NOT_FOUND);
    }
    return reply.code(200).send(listing);
  });

  api.put<{ Params: { id: string } }>('/listings/:id', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const found = ownedListing(listings, request.params.id, account);
    if (isProblem(found)) {
      return fail(reply, found);
    }
    if (!isEditable(found.status)) {
      return fail(reply, ARCHIVED);
    }
    const description = describeListing(request.body);
    if (isProblem(description)) {
      return fail(reply, description);
    }
    listings.replaceDescription(found.id, description);
    return reply.code(200).send(listings.find(found.id));
  });

  for (const action of LIFECYCLE_ACTIONS) {
    api.post<{ Params: { id: string } }>(`/listings/:id/${action}`, async (request, reply) => {
      const account = accountOf(accounts, request.headers.authorization);
      if (!account) {
        return fail(reply, SIGN_IN_REQUIRED);
      }
      const found = ownedListing(listings, request.params.id, account);
      if (isProblem(found)) {
        return fail(reply, found);
      }
      const next = statusAfter(found.status, action);
      if (next === undefined) {
        return fail(reply, { status: 409, error: `cannot ${action} a listing that is ${found.status}` });
      }
      listings.setStatus(found.id, next);
      return reply.code(200).send(listings.find(found.id));
    });
  }
}
