import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Account, AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { calendarOf, describeNights, describeStayLimits } from './calendar';
import { todayUtc } from './dates';
import { describeBookingWindow } from './booking-window';
import { describeArrivalDays } from './arrival-days';
import {
  describeBookingMode,
  describeListing,
  describeTouristTax,
  isProblem,
  isRecord,
  Problem,
} from './listing-description';
import { describeAmenities } from './amenities';
import { describeHouseRules } from './house-rules';
import { describeDiscounts } from './discounts';
import { describeExtraGuests } from './extra-guests';
import { describeLastMinute } from './last-minute';
import { isEditable, LifecycleAction, statusAfter } from './listing-lifecycle';
import { describeSearch } from './listing-search';
import { describeNightPrices, describeSeason, nightPrices } from './seasonal-prices';
import { describeLocation } from './location';
import { Listing } from './listing';
import { ListingStore } from './listing-store';
import { mayManage, type Standing, standingOn } from '../organisations/access';
import type { OrganisationStore } from '../organisations/organisation-store';

const LIFECYCLE_ACTIONS: readonly LifecycleAction[] = ['publish', 'suspend', 'archive'];

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const HOSTS_ONLY: Problem = { status: 403, error: 'only a host can do this' };
const NOT_FOUND: Problem = { status: 404, error: 'there is no such listing' };
const NOT_THE_HOST: Problem = { status: 403, error: 'only the host of the listing can do this' };
const NOT_A_MANAGER: Problem = {
  status: 403,
  error: 'only the host of the listing or a manager of its organisation can do this',
};
const NOT_A_MEMBER: Problem = {
  status: 403,
  error: 'only the host of the listing or a member of its organisation can do this',
};
const ARCHIVED: Problem = { status: 409, error: 'an archived listing cannot be changed' };
const BODY_IS_NOT_OBJECT: Problem = { status: 400, error: 'the body must be a JSON object' };
const NIGHT_BOOKED: Problem = { status: 409, error: 'a booked night cannot be blocked' };
const NIGHT_HELD: Problem = { status: 409, error: 'a held night cannot be blocked' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/** The listing as its host sees it: the host's own. Another host's listing that is not published does not exist for them. */
export async function ownedListing(listings: ListingStore, id: string, account: Account): Promise<Listing | Problem> {
  const listing = await listings.find(id);
  if (!listing) {
    return NOT_FOUND;
  }
  if (listing.hostId === account.id) {
    return listing;
  }
  return listing.status === 'published' ? NOT_THE_HOST : NOT_FOUND;
}

/**
 * The listing as `account` stands to it, when `allowed` takes its standing. Otherwise what is refused: `refusal` for a
 * listing the account may see (a published one, or one it stands to), and not found for a draft it does not stand to.
 */
async function standingListing(
  listings: ListingStore,
  organisations: OrganisationStore,
  id: string,
  account: Account,
  allowed: (standing: Standing) => boolean,
  refusal: Problem,
): Promise<Listing | Problem> {
  const listing = await listings.find(id);
  if (!listing) {
    return NOT_FOUND;
  }
  const standing = await standingOn(listing, account, organisations);
  if (allowed(standing)) {
    return listing;
  }
  return listing.status === 'published' || standing !== undefined ? refusal : NOT_FOUND;
}

/** The listing `account` may read: as its host, or as a member of its organisation, a manager or a viewer. */
export async function seenListing(
  listings: ListingStore,
  organisations: OrganisationStore,
  id: string,
  account: Account,
): Promise<Listing | Problem> {
  return await standingListing(listings, organisations, id, account, standing => standing !== undefined, NOT_A_MEMBER);
}

/** The listing `account` may change: as its host, or as a manager of its organisation. A viewer changes nothing. */
export async function managedListing(
  listings: ListingStore,
  organisations: OrganisationStore,
  id: string,
  account: Account,
): Promise<Listing | Problem> {
  return await standingListing(listings, organisations, id, account, mayManage, NOT_A_MANAGER);
}

/**
 * The listing the request may change: its host's or a manager's, signed in for, and not archived. What is refused comes
 * back as a Problem. Checked before the body, as the description is.
 */
async function changeableListing(
  listings: ListingStore,
  accounts: AccountStore,
  organisations: OrganisationStore,
  id: string,
  header: string | undefined,
): Promise<Listing | Problem> {
  const account = await accountOf(accounts, header);
  if (!account) {
    return SIGN_IN_REQUIRED;
  }
  return await changeableListingOf(listings, organisations, account, id);
}

/** The listing `account` may change (its host or a manager), checked as `changeableListing` checks it. */
export async function changeableListingOf(
  listings: ListingStore,
  organisations: OrganisationStore,
  account: Account,
  id: string,
): Promise<Listing | Problem> {
  const found = await managedListing(listings, organisations, id, account);
  if (isProblem(found)) {
    return found;
  }
  return isEditable(found.status) ? found : ARCHIVED;
}

/**
 * The host's own listing that it may change, and that is not archived. What the host's routes and moving a listing into an
 * organisation use: a manager is no host, so it is refused here.
 */
export async function changeableHostedListingOf(
  listings: ListingStore,
  account: Account,
  id: string,
): Promise<Listing | Problem> {
  const found = await ownedListing(listings, id, account);
  if (isProblem(found)) {
    return found;
  }
  return isEditable(found.status) ? found : ARCHIVED;
}

/**
 * Who is asking: undefined when nobody is signed in, the account otherwise. A token that belongs to no account is a
 * Problem.
 */
async function viewerOf(accounts: AccountStore, header: string | undefined): Promise<Account | undefined | Problem> {
  if (header === undefined) {
    return undefined;
  }
  return (await accountOf(accounts, header)) ?? SIGN_IN_REQUIRED;
}

/**
 * Whether `viewer` (undefined when nobody is signed in) may see the listing at all: a published one, or one it stands to
 * as its host or as a member of its organisation.
 */
export async function canSee(
  listing: Listing,
  viewer: Account | undefined,
  organisations: OrganisationStore,
): Promise<boolean> {
  return listing.status === 'published' || (await standingOn(listing, viewer, organisations)) !== undefined;
}

/** Registers the listing routes on `api`, which is already under the API prefix. */
export function registerListingRoutes(
  api: FastifyInstance,
  listings: ListingStore,
  accounts: AccountStore,
  organisations: OrganisationStore,
): void {
  // Anyone may search, signed in or not, so the Authorization header is not read here.
  api.get<{ Querystring: Record<string, unknown> }>('/listings', async (request, reply) => {
    const search = describeSearch(request.query);
    if (isProblem(search)) {
      return fail(reply, search);
    }
    return reply.code(200).send(await listings.searchPublished(search));
  });

  api.post('/listings', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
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
    return reply.code(201).send({ id: await listings.create(account.id, description) });
  });

  // Registered before `/listings/:id` so that `mine` is not taken for an id.
  api.get('/listings/mine', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    // A host sees its own listings, and those of the organisations it is a member of. Any other account sees the latter
    // alone, and one that is neither a host nor a member is refused.
    if (!account.roles.includes('host') && !(await organisations.isMember(account.id))) {
      return fail(reply, HOSTS_ONLY);
    }
    return reply.code(200).send(await listings.listForAccount(account.id));
  });

  api.get<{ Params: { id: string } }>('/listings/:id', async (request, reply) => {
    // Nobody signed in is fine; a token that is presented but does not belong to an account is refused.
    const viewer = await viewerOf(accounts, request.headers.authorization);
    if (isProblem(viewer)) {
      return fail(reply, viewer);
    }
    const listing = await listings.find(request.params.id);
    if (!listing || !(await canSee(listing, viewer, organisations))) {
      return fail(reply, NOT_FOUND);
    }
    return reply.code(200).send(listing);
  });

  // Anyone who can see the listing reads its calendar: a night is available unless it is blocked, booked or held.
  api.get<{ Params: { id: string }; Querystring: Record<string, unknown> }>(
    '/listings/:id/calendar',
    async (request, reply) => {
      const viewer = await viewerOf(accounts, request.headers.authorization);
      if (isProblem(viewer)) {
        return fail(reply, viewer);
      }
      const listing = await listings.find(request.params.id);
      if (!listing || !(await canSee(listing, viewer, organisations))) {
        return fail(reply, NOT_FOUND);
      }
      const range = describeNights(request.query.from, request.query.to);
      if (isProblem(range)) {
        return fail(reply, range);
      }
      const unavailable = await listings.unavailableNights(listing.id, range.from, range.to);
      return reply.code(200).send(calendarOf(range, unavailable));
    },
  );

  api.put<{ Params: { id: string } }>('/listings/:id', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const found = await managedListing(listings, organisations, request.params.id, account);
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
    await listings.replaceDescription(found.id, description);
    return reply.code(200).send(await listings.find(found.id));
  });

  for (const action of LIFECYCLE_ACTIONS) {
    api.post<{ Params: { id: string } }>(`/listings/:id/${action}`, async (request, reply) => {
      const account = await accountOf(accounts, request.headers.authorization);
      if (!account) {
        return fail(reply, SIGN_IN_REQUIRED);
      }
      const found = await managedListing(listings, organisations, request.params.id, account);
      if (isProblem(found)) {
        return fail(reply, found);
      }
      const next = statusAfter(found.status, action);
      if (next === undefined) {
        return fail(reply, { status: 409, error: `cannot ${action} a listing that is ${found.status}` });
      }
      await listings.setStatus(found.id, next);
      return reply.code(200).send(await listings.find(found.id));
    });
  }

  // Blocking and freeing take the same range: from `from`, up to the night before `to`. Freeing a night not blocked
  // changes nothing, and both answer 204 with no body. A booked or held night cannot be blocked: then no night is, and 409.
  api.post<{ Params: { id: string } }>('/listings/:id/block', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    if (!isRecord(request.body)) {
      return fail(reply, BODY_IS_NOT_OBJECT);
    }
    const range = describeNights(request.body.from, request.body.to);
    if (isProblem(range)) {
      return fail(reply, range);
    }
    const outcome = await listings.blockNights(found.id, range.nights);
    if (outcome !== 'blocked') {
      return fail(reply, outcome === 'booked' ? NIGHT_BOOKED : NIGHT_HELD);
    }
    return reply.code(204).send();
  });

  api.post<{ Params: { id: string } }>('/listings/:id/unblock', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    if (!isRecord(request.body)) {
      return fail(reply, BODY_IS_NOT_OBJECT);
    }
    const range = describeNights(request.body.from, request.body.to);
    if (isProblem(range)) {
      return fail(reply, range);
    }
    await listings.unblockNights(found.id, range.from, range.to);
    return reply.code(204).send();
  });

  // Seasons: the host sets a nightly price for a range of nights, and a later season replaces an earlier one on the nights
  // they share. Clearing a range sets its nights back to the listing's nightly price. Both answer 204 with no body.
  api.post<{ Params: { id: string } }>('/listings/:id/seasonal-prices', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const season = describeSeason(request.body);
    if (isProblem(season)) {
      return fail(reply, season);
    }
    await listings.setSeasonalPrices(found.id, season.range.nights, season.nightlyPrice);
    return reply.code(204).send();
  });

  api.post<{ Params: { id: string } }>('/listings/:id/seasonal-prices/clear', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    if (!isRecord(request.body)) {
      return fail(reply, BODY_IS_NOT_OBJECT);
    }
    const range = describeNights(request.body.from, request.body.to);
    if (isProblem(range)) {
      return fail(reply, range);
    }
    await listings.clearSeasonalPrices(found.id, range.from, range.to);
    return reply.code(204).send();
  });

  // Bulk prices: the host, or a manager of its organisation, sets the nightly price of each night given, in one request. Each
  // night is a season of that one night, replacing what an earlier season said for it. All or nothing: a refused list
  // changes no night. Quotes and bookings already given keep their prices. Answers 204 with no body.
  api.put<{ Params: { id: string } }>('/listings/:id/prices', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const prices = describeNightPrices(request.body, todayUtc());
    if (isProblem(prices)) {
      return fail(reply, prices);
    }
    await listings.setNightPrices(found.id, prices);
    return reply.code(204).send();
  });

  // Anyone who can see the listing reads the price of each night of a range: its season's, or the nightly price.
  api.get<{ Params: { id: string }; Querystring: Record<string, unknown> }>(
    '/listings/:id/prices',
    async (request, reply) => {
      const viewer = await viewerOf(accounts, request.headers.authorization);
      if (isProblem(viewer)) {
        return fail(reply, viewer);
      }
      const listing = await listings.find(request.params.id);
      if (!listing || !(await canSee(listing, viewer, organisations))) {
        return fail(reply, NOT_FOUND);
      }
      const range = describeNights(request.query.from, request.query.to);
      if (isProblem(range)) {
        return fail(reply, range);
      }
      const seasons = await listings.seasonalPricesOf(listing.id, range.from, range.to);
      const prices = nightPrices(range.nights, listing.nightlyPrice, seasons);
      return reply.code(200).send(range.nights.map((date, index) => ({ date, nightlyPrice: prices[index] })));
    },
  );

  api.put<{ Params: { id: string } }>('/listings/:id/stay-limits', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const limits = describeStayLimits(request.body);
    if (isProblem(limits)) {
      return fail(reply, limits);
    }
    await listings.setStayLimits(found.id, limits);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The city's tourist tax: the host declares it, and a quote names it as an external fee. Replaces the amount.
  api.put<{ Params: { id: string } }>('/listings/:id/tourist-tax', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const perGuestPerNight = describeTouristTax(request.body);
    if (isProblem(perGuestPerNight)) {
      return fail(reply, perGuestPerNight);
    }
    await listings.setTouristTax(found.id, perGuestPerNight);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The booking mode: `instant` confirms a stay at once, `request` makes it a request the host decides on. It may change
  // at any time; a request already made stays a request.
  api.put<{ Params: { id: string } }>('/listings/:id/booking-mode', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const mode = describeBookingMode(request.body);
    if (isProblem(mode)) {
      return fail(reply, mode);
    }
    await listings.setBookingMode(found.id, mode);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The amenities: the host declares the whole set, from the list in `amenities.ts`. It replaces the set declared before;
  // an empty list declares none.
  api.put<{ Params: { id: string } }>('/listings/:id/amenities', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const amenities = describeAmenities(request.body);
    if (isProblem(amenities)) {
      return fail(reply, amenities);
    }
    await listings.setAmenities(found.id, amenities);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The location: the host places the listing by its latitude and longitude, in degrees. It replaces the place before.
  api.put<{ Params: { id: string } }>('/listings/:id/location', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const location = describeLocation(request.body);
    if (isProblem(location)) {
      return fail(reply, location);
    }
    await listings.setLocation(found.id, location);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The long-stay discounts: the host declares both at once, and they replace the ones declared before. A stay of 7
  // nights or more gets the weekly one, one of 28 nights or more the monthly one instead.
  api.put<{ Params: { id: string } }>('/listings/:id/discounts', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const discounts = describeDiscounts(request.body);
    if (isProblem(discounts)) {
      return fail(reply, discounts);
    }
    await listings.setDiscounts(found.id, discounts);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The extra guests: the host declares the guests the price includes and the fee per guest above them and per night, both
  // at once, and they replace the ones declared before. A quote for more guests than that gets the fee as a line of its own.
  api.put<{ Params: { id: string } }>('/listings/:id/extra-guests', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const extra = describeExtraGuests(request.body);
    if (isProblem(extra)) {
      return fail(reply, extra);
    }
    await listings.setExtraGuests(found.id, extra);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The last-minute discount: the host declares the percentage and the days ahead it reaches, both at once, and they replace
  // the ones declared before. A quote for a stay that checks in within those days gets the discount as a line of its own.
  api.put<{ Params: { id: string } }>('/listings/:id/last-minute', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const lastMinute = describeLastMinute(request.body);
    if (isProblem(lastMinute)) {
      return fail(reply, lastMinute);
    }
    await listings.setLastMinute(found.id, lastMinute);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The booking window: the host declares the fewest days of notice a stay needs and how many days ahead it may start, both
  // at once, and they replace the ones declared before. A quote for a stay outside it is refused, and a search leaves it out.
  api.put<{ Params: { id: string } }>('/listings/:id/booking-window', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const window = describeBookingWindow(request.body);
    if (isProblem(window)) {
      return fail(reply, window);
    }
    await listings.setBookingWindow(found.id, window);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The arrival days: the host declares the days a stay may start on and the days it may end on, both at once, and they
  // replace the ones declared before. A quote for a stay on another day is refused, and a search leaves it out.
  api.put<{ Params: { id: string } }>('/listings/:id/arrival-days', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const days = describeArrivalDays(request.body);
    if (isProblem(days)) {
      return fail(reply, days);
    }
    await listings.setArrivalDays(found.id, days);
    return reply.code(200).send(await listings.find(found.id));
  });

  // The house rules: the host declares all of them at once, and they replace the ones declared before.
  api.put<{ Params: { id: string } }>('/listings/:id/house-rules', async (request, reply) => {
    const found = await changeableListing(
      listings,
      accounts,
      organisations,
      request.params.id,
      request.headers.authorization,
    );
    if (isProblem(found)) {
      return fail(reply, found);
    }
    const rules = describeHouseRules(request.body);
    if (isProblem(rules)) {
      return fail(reply, rules);
    }
    await listings.setHouseRules(found.id, rules);
    return reply.code(200).send(await listings.find(found.id));
  });
}
