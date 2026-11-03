import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { todayUtc } from '../listings/dates';
import { Problem, isProblem } from '../listings/listing-description';
import type { ListingStore } from '../listings/listing-store';
import { describeQuoteRequest } from './quote-request';
import type { QuoteStore } from './quote-store';
import { listingForStay, priceFor, refuseStay } from './stay-terms';
import type { PromotionCodeStore } from '../promotions/promotion-code-store';
import type { Promotion } from '../promotions/promotion-code';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const NO_SUCH_QUOTE: Problem = { status: 404, error: 'there is no such quote' };
const NO_SUCH_CODE: Problem = { status: 422, error: 'there is no such promotion code on this listing' };
const NO_CODE_USES_LEFT: Problem = { status: 422, error: 'the promotion code has no uses left' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the quote routes on `api`, which is already under the API prefix. A quote is valid for `quoteTtlSeconds`
 * seconds after it is given, and only the account that asked for it may read it. A promotion code given with a quote must
 * be one of the listing's, with uses left, or the quote is refused.
 */
export function registerQuoteRoutes(
  api: FastifyInstance,
  quotes: QuoteStore,
  listings: ListingStore,
  promotionCodes: PromotionCodeStore,
  accounts: AccountStore,
  quoteTtlSeconds: number,
): void {
  api.post('/quotes', async (request, reply) => {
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
    const today = todayUtc();
    const refusal = refuseStay(
      listing,
      range,
      guests,
      today,
      await listings.unavailableNights(listing.id, range.from, range.to, account.id),
    );
    if (refusal) {
      return fail(reply, refusal);
    }

    let promotion: Promotion | undefined;
    if (asked.code !== null) {
      const code = await promotionCodes.findByCode(listing.id, asked.code);
      if (!code) {
        return fail(reply, NO_SUCH_CODE);
      }
      if (code.usesLeft < 1) {
        return fail(reply, NO_CODE_USES_LEFT);
      }
      promotion = { code: code.code, percent: code.percent };
    }

    const { lines, total, code, nightlyPrices } = await priceFor(listings, listing, range, guests, today, promotion);
    const validUntil = new Date(Date.now() + quoteTtlSeconds * 1000).toISOString();
    const id = await quotes.create(account.id, {
      listingId: listing.id,
      checkIn: range.from,
      checkOut: range.to,
      guests,
      nights: range.nights.length,
      nightlyPrices,
      lines,
      total,
      code,
      cancellationPolicy: listing.cancellationPolicy,
      validUntil,
      houseRules: listing.houseRules,
    });
    return reply.code(201).send({ id });
  });

  // The account's own quotes, the most recently given first, each saying whether it is still valid.
  api.get('/quotes/mine', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const now = Date.now();
    return reply.code(200).send(
      (await quotes.listByRequester(account.id)).map(q => ({
        id: q.id,
        listingId: q.listingId,
        checkIn: q.checkIn,
        checkOut: q.checkOut,
        guests: q.guests,
        total: q.total,
        validUntil: q.validUntil,
        valid: Date.parse(q.validUntil) > now,
      })),
    );
  });

  api.get<{ Params: { id: string } }>('/quotes/:id', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const stored = await quotes.find(request.params.id);
    if (!stored || stored.requesterId !== account.id) {
      return fail(reply, NO_SUCH_QUOTE);
    }
    return reply.code(200).send(stored.quote);
  });
}
