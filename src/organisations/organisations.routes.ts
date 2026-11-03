import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isProblem, isRecord, Problem } from '../listings/listing-description';
import type { ListingStore } from '../listings/listing-store';
import { changeableHostedListingOf } from '../listings/listings.routes';
import { describeMemberRequest, describeOrganisationName } from './organisation';
import type { OrganisationStore } from './organisation-store';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const HOSTS_ONLY: Problem = { status: 403, error: 'only a host can do this' };
const OWNER_ONLY: Problem = { status: 403, error: 'only the owner of the organisation can do this' };
const BODY_IS_NOT_OBJECT: Problem = { status: 400, error: 'the body must be a JSON object' };
const NOT_FOUND: Problem = { status: 404, error: 'there is no such organisation' };
const NO_SUCH_ACCOUNT: Problem = { status: 404, error: 'there is no account with that email' };
const NO_SUCH_MEMBER: Problem = { status: 404, error: 'there is no such member of the organisation' };
const OWNER_IS_NO_MEMBER: Problem = { status: 422, error: 'the owner of the organisation is no member of it' };
const ALREADY_IN_ORGANISATION: Problem = { status: 409, error: 'a listing already in an organisation cannot be moved' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the organisation routes on `api`, which is already under the API prefix. An organisation is seen by its owner
 * and by its members. Another account's organisation does not exist for anyone else: it answers 404.
 */
export function registerOrganisationRoutes(
  api: FastifyInstance,
  organisations: OrganisationStore,
  listings: ListingStore,
  accounts: AccountStore,
): void {
  // Creating one: only a host creates an organisation, and its creator is its owner.
  api.post('/organisations', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    const name = describeOrganisationName(request.body);
    if (isProblem(name)) {
      return fail(reply, name);
    }
    return reply.code(201).send({ id: await organisations.create(account.id, name) });
  });

  // Registered before `/organisations/:id` so that `mine` is not taken for an id. The owner's organisations, the most
  // recently created first.
  api.get('/organisations/mine', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    if (!account.roles.includes('host')) {
      return fail(reply, HOSTS_ONLY);
    }
    return reply.code(200).send(await organisations.listOwnedBy(account.id));
  });

  // The organisation, with its members, to its owner and its members.
  api.get<{ Params: { id: string } }>('/organisations/:id', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const organisation = await organisations.findVisible(request.params.id, account.id);
    if (!organisation) {
      return fail(reply, NOT_FOUND);
    }
    return reply.code(200).send(organisation);
  });

  // Adding an account as a member, or changing the role of one already in: only the owner does it, by the account's email.
  // Answers the member as it now is, 201 when it was added and 200 when its role was changed. The owner is no member.
  api.post<{ Params: { id: string } }>('/organisations/:id/members', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const organisation = await organisations.findVisible(request.params.id, account.id);
    if (!organisation) {
      return fail(reply, NOT_FOUND);
    }
    if (organisation.ownerId !== account.id) {
      return fail(reply, OWNER_ONLY);
    }
    const member = describeMemberRequest(request.body);
    if (isProblem(member)) {
      return fail(reply, member);
    }
    const added = await accounts.findByEmail(member.email);
    if (!added) {
      return fail(reply, NO_SUCH_ACCOUNT);
    }
    if (added.id === organisation.ownerId) {
      return fail(reply, OWNER_IS_NO_MEMBER);
    }
    const outcome = await organisations.setMember(organisation.id, added.id, member.role);
    return reply
      .code(outcome === 'added' ? 201 : 200)
      .send({ accountId: added.id, email: added.email, role: member.role });
  });

  // Removing a member: only the owner does it, and the member loses what its role gave it at once. Answers 204.
  api.post<{ Params: { id: string; accountId: string } }>(
    '/organisations/:id/members/:accountId/remove',
    async (request, reply) => {
      const account = await accountOf(accounts, request.headers.authorization);
      if (!account) {
        return fail(reply, SIGN_IN_REQUIRED);
      }
      const organisation = await organisations.findVisible(request.params.id, account.id);
      if (!organisation) {
        return fail(reply, NOT_FOUND);
      }
      if (organisation.ownerId !== account.id) {
        return fail(reply, OWNER_ONLY);
      }
      if (!(await organisations.removeMember(organisation.id, request.params.accountId))) {
        return fail(reply, NO_SUCH_MEMBER);
      }
      return reply.code(204).send();
    },
  );

  // Moving a listing into an organisation: the listing's host, who must also own the organisation, moves it. The listing
  // stays its host's; nothing else changes for anyone. A listing already in an organisation is refused, even for the one
  // it is in. Answers the listing as it now is.
  api.post<{ Params: { id: string } }>('/listings/:id/move-to-organisation', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const listing = await changeableHostedListingOf(listings, account, request.params.id);
    if (isProblem(listing)) {
      return fail(reply, listing);
    }
    const organisationId = describeOrganisationId(request.body);
    if (isProblem(organisationId)) {
      return fail(reply, organisationId);
    }
    const organisation = await organisations.findOwned(organisationId, account.id);
    if (!organisation) {
      return fail(reply, NOT_FOUND);
    }
    const outcome = await organisations.moveListing(listing.id, organisation.id);
    if (outcome === 'already-in-organisation') {
      return fail(reply, ALREADY_IN_ORGANISATION);
    }
    return reply.code(200).send(await listings.find(listing.id));
  });
}

/** Reads the organisation id from a move's body: a string, or a 400. */
function describeOrganisationId(body: unknown): string | Problem {
  if (!isRecord(body)) {
    return BODY_IS_NOT_OBJECT;
  }
  const { organisationId } = body;
  if (typeof organisationId !== 'string') {
    return { status: 400, error: 'organisationId must be a string' };
  }
  return organisationId;
}
