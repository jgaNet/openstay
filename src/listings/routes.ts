import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { optionalAccount, requireAccount, requireRole } from '../accounts/routes';
import { answerErrors } from '../errors';
import { ArrivalDaysInput } from './arrival-days';
import { BookingWindow } from './booking-window';
import { NightRange, StayLimits } from './calendar';
import { HouseRules } from './house-rules';
import { Discounts, DescriptionInput, LastMinute, Listings, SeasonalPriceInput } from './listings';
import {
  LISTING_REPORT_REASONS,
  ListingReportInput,
  ListingReports,
  MAX_LISTING_REPORT_DETAILS,
} from './listing-reports';
import { NightPriceInput } from './night-prices';
import { parseSearch, SearchQuery } from './search';
import { inRatingOrder, Ratings } from '../reviews/ratings';
import { HostTraders } from '../hosts/trader';

const rangeSchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

const stayLimitsSchema = {
  type: 'object',
  required: ['minNights', 'maxNights'],
  properties: { minNights: { type: 'integer' }, maxNights: { type: 'integer' } },
} as const;

const bookingWindowSchema = {
  type: 'object',
  required: ['minNoticeDays', 'maxAdvanceDays'],
  properties: { minNoticeDays: { type: 'integer' }, maxAdvanceDays: { type: 'integer' } },
} as const;

const arrivalDaysSchema = {
  type: 'object',
  required: ['checkInDays', 'checkOutDays'],
  properties: {
    checkInDays: { type: 'array', items: { type: 'string' } },
    checkOutDays: { type: 'array', items: { type: 'string' } },
  },
} as const;

const bookingModeSchema = {
  type: 'object',
  required: ['mode'],
  properties: { mode: { type: 'string' } },
} as const;

const touristTaxSchema = {
  type: 'object',
  required: ['perGuestPerNight'],
  properties: { perGuestPerNight: { type: 'integer' } },
} as const;

const discountsSchema = {
  type: 'object',
  required: ['weeklyPercent', 'monthlyPercent'],
  properties: { weeklyPercent: { type: 'integer' }, monthlyPercent: { type: 'integer' } },
} as const;

const extraGuestsSchema = {
  type: 'object',
  required: ['fromGuests', 'perGuestPerNight'],
  properties: { fromGuests: { type: 'integer' }, perGuestPerNight: { type: 'integer' } },
} as const;

const lastMinuteSchema = {
  type: 'object',
  required: ['withinDays', 'percent'],
  properties: { withinDays: { type: 'integer' }, percent: { type: 'integer' } },
} as const;

const seasonalPriceSchema = {
  type: 'object',
  required: ['from', 'to', 'nightlyPrice'],
  properties: { from: { type: 'string' }, to: { type: 'string' }, nightlyPrice: { type: 'integer' } },
} as const;

const nightPricesSchema = {
  type: 'object',
  required: ['prices'],
  properties: {
    prices: {
      type: 'array',
      items: {
        type: 'object',
        required: ['date', 'nightlyPrice'],
        properties: { date: { type: 'string' }, nightlyPrice: { type: 'integer' } },
      },
    },
  },
} as const;

const amenitiesSchema = {
  type: 'object',
  required: ['amenities'],
  properties: { amenities: { type: 'array', items: { type: 'string' } } },
} as const;

const houseRulesSchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

/** A registration number as a host gives it: the text, checked by the listing (1 to 50 characters, not only spaces). */
const registrationNumberSchema = {
  type: 'object',
  required: ['number'],
  properties: { number: { type: 'string' } },
} as const;

/** A country as a host gives it: a code, which the listing checks against its list (422) rather than the schema (400). */
const countrySchema = {
  type: 'object',
  required: ['country'],
  properties: { country: { type: 'string' } },
} as const;

const locationSchema = {
  type: 'object',
  required: ['latitude', 'longitude'],
  properties: { latitude: {}, longitude: {} },
} as const;

/** A report of a listing: a reason from the list, and details of at most 1,000 characters when given. */
const listingReportSchema = {
  type: 'object',
  required: ['reason'],
  properties: {
    reason: { type: 'string', enum: [...LISTING_REPORT_REASONS] },
    details: { type: 'string', maxLength: MAX_LISTING_REPORT_DETAILS },
  },
} as const;

const descriptionSchema = {
  type: 'object',
  required: ['title', 'city', 'capacity', 'nightlyPrice', 'cleaningFee', 'cancellationPolicy'],
  properties: {
    title: { type: 'string' },
    city: { type: 'string' },
    capacity: { type: 'integer' },
    nightlyPrice: { type: 'integer' },
    cleaningFee: { type: 'integer' },
    cancellationPolicy: { type: 'string' },
  },
} as const;

/**
 * The listing routes. Authentication runs before the body is checked, so a request without a token
 * is answered `401` whatever its body; the rest of the refusals come from the listings themselves.
 */
export async function listingRoutes(
  app: FastifyInstance,
  {
    accounts,
    listings,
    ratings,
    reports,
    traders,
  }: { accounts: Accounts; listings: Listings; ratings: Ratings; reports: ListingReports; traders: HostTraders },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);
  const host = [requireAccount(accounts), requireRole('host')];

  // A listing made without a country is in France (request 84); a country given must be one of the list.
  app.post<{ Body: DescriptionInput & { country?: string } }>(
    '/listings',
    {
      schema: {
        body: { ...descriptionSchema, properties: { ...descriptionSchema.properties, country: { type: 'string' } } },
      },
      preValidation: host,
    },
    async (request, reply) => {
      const id = await listings.create(request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  // Anyone may search, signed in or not, by a city, an area of the map, or both; a search that makes no sense is refused
  // with a 400 by `parseSearch`. The order is the search's own, or the rating order when `sort=rating`; the header
  // `X-Order` states which one the answer is in.
  app.get<{ Querystring: SearchQuery }>('/listings', async (request, reply) => {
    const search = parseSearch(request.query);
    const found = await listings.search(search);
    const ratingOf = await ratings.ofListings(found.map(listing => listing.id));
    const rated = found.map(listing => ({ ...listing, rating: ratingOf.get(listing.id) ?? null }));
    const answer = search.sort === 'rating' ? inRatingOrder(rated) : rated;
    return reply.code(200).header('X-Order', search.sort).send(answer);
  });

  app.get('/listings/mine', { preValidation: host }, async (request, reply) => {
    return reply.code(200).send(await listings.mine(request.account!.id));
  });

  app.get<{ Params: { id: string } }>(
    '/listings/:id',
    { preHandler: optionalAccount(accounts) },
    async (request, reply) => {
      const listing = await listings.get(request.params.id, request.account?.id);
      // The host's trader information as it stands (request 78): null while the host is private. The registration number (request 79): null until given.
      const trader = (await traders.forHost(listing.hostId)) ?? null;
      const registrationNumber = await listings.registrationNumberOf(listing.id);
      return reply
        .code(200)
        .send({ ...listing, rating: await ratings.ofListing(listing.id), trader, registrationNumber });
    },
  );

  app.put<{ Params: { id: string }; Body: DescriptionInput }>(
    '/listings/:id',
    { schema: { body: descriptionSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await listings.update(request.params.id, request.account!.id, request.body));
    },
  );

  // A signed-in account that may see a listing reports it, once while its report is open; the listing itself stays as it is.
  app.post<{ Params: { id: string }; Body: ListingReportInput }>(
    '/listings/:id/report',
    { schema: { body: listingReportSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await reports.report(request.params.id, request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Params: { id: string } }>('/listings/:id/publish', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await listings.publish(request.params.id, request.account!.id));
  });

  app.post<{ Params: { id: string } }>('/listings/:id/suspend', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await listings.suspend(request.params.id, request.account!.id));
  });

  app.post<{ Params: { id: string } }>('/listings/:id/archive', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await listings.archive(request.params.id, request.account!.id));
  });

  // The calendar: blocking and freeing nights answer the calendar of the range as it now stands.
  app.post<{ Params: { id: string }; Body: NightRange }>(
    '/listings/:id/block',
    { schema: { body: rangeSchema }, preValidation: signedIn },
    async (request, reply) => {
      const hostId = request.account!.id;
      await listings.blockNights(request.params.id, hostId, request.body);
      return reply.code(200).send(await listings.calendar(request.params.id, hostId, request.body));
    },
  );

  app.post<{ Params: { id: string }; Body: NightRange }>(
    '/listings/:id/unblock',
    { schema: { body: rangeSchema }, preValidation: signedIn },
    async (request, reply) => {
      const hostId = request.account!.id;
      await listings.freeNights(request.params.id, hostId, request.body);
      return reply.code(200).send(await listings.calendar(request.params.id, hostId, request.body));
    },
  );

  app.put<{ Params: { id: string }; Body: StayLimits }>(
    '/listings/:id/stay-limits',
    { schema: { body: stayLimitsSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { minNights, maxNights } = request.body;
      return reply
        .code(200)
        .send(await listings.setStayLimits(request.params.id, request.account!.id, { minNights, maxNights }));
    },
  );

  // How much notice a stay needs and how far ahead it may start: a host declares both at once, in whole days.
  app.put<{ Params: { id: string }; Body: BookingWindow }>(
    '/listings/:id/booking-window',
    { schema: { body: bookingWindowSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { minNoticeDays, maxAdvanceDays } = request.body;
      return reply
        .code(200)
        .send(
          await listings.setBookingWindow(request.params.id, request.account!.id, { minNoticeDays, maxAdvanceDays }),
        );
    },
  );

  // The days of the week a stay may start on and end on: a host declares both lists at once; every day until then.
  app.put<{ Params: { id: string }; Body: ArrivalDaysInput }>(
    '/listings/:id/arrival-days',
    { schema: { body: arrivalDaysSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { checkInDays, checkOutDays } = request.body;
      return reply
        .code(200)
        .send(await listings.setArrivalDays(request.params.id, request.account!.id, { checkInDays, checkOutDays }));
    },
  );

  // How a listing is booked: at once (`instant`, the default) or as a request the host decides (`request`).
  app.put<{ Params: { id: string }; Body: { mode: string } }>(
    '/listings/:id/booking-mode',
    { schema: { body: bookingModeSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await listings.setBookingMode(request.params.id, request.account!.id, request.body.mode));
    },
  );

  // The tourist tax per guest and per night, in cents: a host declares it, and it is 0 until then.
  app.put<{ Params: { id: string }; Body: { perGuestPerNight: number } }>(
    '/listings/:id/tourist-tax',
    { schema: { body: touristTaxSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await listings.setTouristTax(request.params.id, request.account!.id, request.body.perGuestPerNight));
    },
  );

  // The discounts for a longer stay: a host declares both percentages at once; they are 0 until then.
  app.put<{ Params: { id: string }; Body: Discounts }>(
    '/listings/:id/discounts',
    { schema: { body: discountsSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { weeklyPercent, monthlyPercent } = request.body;
      return reply
        .code(200)
        .send(await listings.setDiscounts(request.params.id, request.account!.id, { weeklyPercent, monthlyPercent }));
    },
  );

  // The fee per guest above the guests the price includes, per night, in cents; none until set.
  app.put<{ Params: { id: string }; Body: { fromGuests: number; perGuestPerNight: number } }>(
    '/listings/:id/extra-guests',
    { schema: { body: extraGuestsSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { fromGuests, perGuestPerNight } = request.body;
      return reply
        .code(200)
        .send(await listings.setExtraGuests(request.params.id, request.account!.id, { fromGuests, perGuestPerNight }));
    },
  );

  // The last-minute discount: a percentage off a stay whose check-in is at most `withinDays` days from today; none until set.
  app.put<{ Params: { id: string }; Body: LastMinute }>(
    '/listings/:id/last-minute',
    { schema: { body: lastMinuteSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { withinDays, percent } = request.body;
      return reply
        .code(200)
        .send(await listings.setLastMinute(request.params.id, request.account!.id, { withinDays, percent }));
    },
  );

  // What a listing offers: the host declares the whole set at once, from the amenities the application knows.
  app.put<{ Params: { id: string }; Body: { amenities: string[] } }>(
    '/listings/:id/amenities',
    { schema: { body: amenitiesSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await listings.setAmenities(request.params.id, request.account!.id, request.body.amenities));
    },
  );

  // The registration number a city may ask of a listing (request 79): its host or a manager gives it, until the listing is archived.
  // Answers the number as it is kept.
  app.put<{ Params: { id: string }; Body: { number: string } }>(
    '/listings/:id/registration-number',
    { schema: { body: registrationNumberSchema }, preValidation: signedIn },
    async (request, reply) => {
      const registrationNumber = await listings.setRegistrationNumber(
        request.params.id,
        request.account!.id,
        request.body.number,
      );
      return reply.code(200).send({ registrationNumber });
    },
  );

  // Where a listing is, in degrees. The coordinates are untyped in the schema, so a text is refused by the listing (422)
  // rather than coerced into a number.
  app.put<{ Params: { id: string }; Body: { latitude: unknown; longitude: unknown } }>(
    '/listings/:id/location',
    { schema: { body: locationSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await listings.setLocation(request.params.id, request.account!.id, request.body));
    },
  );

  // The country a listing is in (request 84). A change of country undoes a verification, as a change of city does.
  app.put<{ Params: { id: string }; Body: { country: unknown } }>(
    '/listings/:id/country',
    { schema: { body: countrySchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await listings.setCountry(request.params.id, request.account!.id, request.body.country));
    },
  );

  // What a stay allows and when it starts and ends: the host declares all of it at once.
  app.put<{ Params: { id: string }; Body: HouseRules }>(
    '/listings/:id/house-rules',
    { schema: { body: houseRulesSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { pets, smoking, events, checkInFrom, checkOutBefore } = request.body;
      return reply.code(200).send(
        await listings.setHouseRules(request.params.id, request.account!.id, {
          pets,
          smoking,
          events,
          checkInFrom,
          checkOutBefore,
        }),
      );
    },
  );

  // The nightly price of each night: a host sets a season's price for a range of nights or clears it, and anyone who
  // sees the listing reads the price of each night. Setting or clearing answers the prices of the range as they now stand.
  app.post<{ Params: { id: string }; Body: SeasonalPriceInput }>(
    '/listings/:id/seasonal-prices',
    { schema: { body: seasonalPriceSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { from, to, nightlyPrice } = request.body;
      return reply
        .code(200)
        .send(await listings.setSeasonalPrice(request.params.id, request.account!.id, { from, to, nightlyPrice }));
    },
  );

  app.post<{ Params: { id: string }; Body: NightRange }>(
    '/listings/:id/seasonal-prices/clear',
    { schema: { body: rangeSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await listings.clearSeasonalPrices(request.params.id, request.account!.id, request.body));
    },
  );

  // The nightly price of many nights at once: each night given is a season of one night. All or none: a night given twice,
  // a night before today or a price under 100 cents refuses the whole change. Answers the nights given, at their prices.
  app.put<{ Params: { id: string }; Body: { prices: NightPriceInput[] } }>(
    '/listings/:id/prices',
    { schema: { body: nightPricesSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await listings.setNightPrices(request.params.id, request.account!.id, request.body.prices));
    },
  );

  app.get<{ Params: { id: string }; Querystring: NightRange }>(
    '/listings/:id/prices',
    { schema: { querystring: rangeSchema }, preHandler: optionalAccount(accounts) },
    async (request, reply) => {
      return reply.code(200).send(await listings.prices(request.params.id, request.account?.id, request.query));
    },
  );

  app.get<{ Params: { id: string }; Querystring: NightRange }>(
    '/listings/:id/calendar',
    { schema: { querystring: rangeSchema }, preHandler: optionalAccount(accounts) },
    async (request, reply) => {
      return reply.code(200).send(await listings.calendar(request.params.id, request.account?.id, request.query));
    },
  );
}
