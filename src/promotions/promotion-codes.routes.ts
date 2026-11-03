import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { changeableListingOf, managedListing } from '../listings/listings.routes';
import { isProblem, Problem } from '../listings/listing-description';
import type { ListingStore } from '../listings/listing-store';
import type { OrganisationStore } from '../organisations/organisation-store';
import { isUniqueViolation } from '../database';
import { describePromotionCode } from './promotion-code';
import type { PromotionCodeStore } from './promotion-code-store';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const CODE_TAKEN: Problem = { status: 409, error: 'the listing already has a promotion code of that name' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the promotion code routes on `api`, which is already under the API prefix. Only the host of a listing, or a
 * manager of its organisation, creates its codes and lists them; a code is no longer made on an archived listing.
 */
export function registerPromotionCodeRoutes(
  api: FastifyInstance,
  promotionCodes: PromotionCodeStore,
  listings: ListingStore,
  accounts: AccountStore,
  organisations: OrganisationStore,
): void {
  api.post<{ Params: { id: string } }>('/listings/:id/codes', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const found = await changeableListingOf(listings, organisations, account, request.params.id);
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const description = describePromotionCode(request.body);
    if (isProblem(description)) {
      return fail(reply, description);
    }
    try {
      const id = await promotionCodes.create(found.id, description);
      return reply.code(201).send({ id });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return fail(reply, CODE_TAKEN);
      }
      throw error;
    }
  });

  api.get<{ Params: { id: string } }>('/listings/:id/codes', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const found = await managedListing(listings, organisations, request.params.id, account);
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const codes = await promotionCodes.listOf(found.id);
    return reply
      .code(200)
      .send(codes.map(({ id, code, percent, uses, usesLeft }) => ({ id, code, percent, uses, usesLeft })));
  });
}
