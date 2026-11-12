import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors, Refusal } from '../errors';
import { NightRange } from '../listings/calendar';
import { Listings, SeasonalPriceInput } from '../listings/listings';
import { HostDashboard } from './dashboard';
import { HostEarnings } from './earnings';
import { HostStatement, StatementQuery } from './statement';
import { HostTouristTax } from './tourist-tax';
import { HostBankDetails } from '../payments/bank-details';
import { HostTraders, TraderInformation } from './trader';

const bankDetailsSchema = {
  type: 'object',
  required: ['iban', 'holder'],
  properties: { iban: { type: 'string' }, holder: { type: 'string' } },
} as const;

const traderSchema = {
  type: 'object',
  required: ['legalName', 'registrationNumber', 'address'],
  properties: {
    legalName: { type: 'string' },
    registrationNumber: { type: 'string' },
    address: { type: 'string' },
  },
} as const;

const rangeSchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

const statementSchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' }, currency: { type: 'string' } },
} as const;

const monthSchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' } },
} as const;

const yearSchema = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string' }, currency: { type: 'string' } },
} as const;

/** A bulk change: the listings it names, and the range of nights it changes on each of them. */
interface BulkNights extends NightRange {
  listingIds: string[];
}

const bulkBlockSchema = {
  type: 'object',
  required: ['listingIds', 'from', 'to'],
  properties: {
    listingIds: { type: 'array', items: { type: 'string' } },
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

const bulkSeasonalPriceSchema = {
  type: 'object',
  required: ['listingIds', 'from', 'to', 'nightlyPrice'],
  properties: {
    listingIds: { type: 'array', items: { type: 'string' } },
    from: { type: 'string' },
    to: { type: 'string' },
    nightlyPrice: { type: 'integer' },
  },
} as const;

/**
 * The host dashboard routes, the host statement, the earnings by month, the tourist tax collected and the bulk calendar routes.
 * Only a signed-in host uses them, and each host reads its own listings only: the bookings of all of them over a range of nights,
 * the occupancy of each, the money of their bookings over a range of dates, what they earned in each month of a year (the statement
 * and the earnings each in one currency, euros when none is asked; request 89), and the
 * tourist tax they collected in a month, per city. A bulk change to several listings is all or nothing: every listing named
 * changes, or none does. A host also sets the bank details it is paid on directly, and reads them back: a host has none until
 * it sets some, and setting them again replaces them.
 */
export async function hostRoutes(
  app: FastifyInstance,
  {
    accounts,
    listings,
    dashboard,
    statement,
    touristTax,
    earnings,
    bankDetails,
    traders,
  }: {
    accounts: Accounts;
    listings: Listings;
    dashboard: HostDashboard;
    statement: HostStatement;
    touristTax: HostTouristTax;
    earnings: HostEarnings;
    bankDetails: HostBankDetails;
    traders: HostTraders;
  },
) {
  app.setErrorHandler(answerErrors);

  const host = [requireAccount(accounts), requireRole('host')];

  app.put<{ Body: { iban: string; holder: string } }>(
    '/hosts/me/bank-details',
    { schema: { body: bankDetailsSchema }, preValidation: host },
    async (request, reply) => {
      const { iban, holder, changedAt } = await bankDetails.set(
        request.account!.id,
        request.body.iban,
        request.body.holder,
      );
      return reply.code(200).send({ iban, holder, changedAt });
    },
  );

  app.get('/hosts/me/bank-details', { preValidation: host }, async (request, reply) => {
    const details = await bankDetails.forHost(request.account!.id);
    if (details === undefined) {
      throw new Refusal(404, 'the host has no bank details yet');
    }
    return reply.code(200).send(details);
  });

  app.put<{ Body: TraderInformation }>(
    '/hosts/me/trader',
    { schema: { body: traderSchema }, preValidation: host },
    async (request, reply) => {
      return reply.code(200).send(await traders.set(request.account!.id, request.body));
    },
  );

  app.post('/hosts/me/trader/clear', { preValidation: host }, async (request, reply) => {
    await traders.clear(request.account!.id);
    return reply.code(204).send();
  });

  app.get('/hosts/me/trader', { preValidation: host }, async (request, reply) => {
    const trader = await traders.forHost(request.account!.id);
    if (trader === undefined) {
      throw new Refusal(404, 'the host is private: it has no trader information');
    }
    return reply.code(200).send(trader);
  });

  app.get<{ Querystring: StatementQuery }>(
    '/hosts/me/statement',
    { schema: { querystring: statementSchema }, preValidation: host },
    async (request, reply) => {
      return reply.code(200).send(await statement.statementOf(request.account!.id, request.query));
    },
  );

  app.get<{ Querystring: { year: string; currency?: string } }>(
    '/hosts/me/earnings',
    { schema: { querystring: yearSchema }, preValidation: host },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await earnings.earningsOf(request.account!.id, request.query.year, request.query.currency));
    },
  );

  app.get<{ Querystring: { month: string } }>(
    '/hosts/me/tourist-tax',
    { schema: { querystring: monthSchema }, preValidation: host },
    async (request, reply) => {
      return reply.code(200).send(await touristTax.collectedOf(request.account!.id, request.query.month));
    },
  );

  app.get<{ Querystring: NightRange }>(
    '/hosts/me/bookings',
    { schema: { querystring: rangeSchema }, preValidation: host },
    async (request, reply) => {
      return reply.code(200).send(await dashboard.bookingsBetween(request.account!.id, request.query));
    },
  );

  app.get<{ Querystring: NightRange }>(
    '/hosts/me/occupancy',
    { schema: { querystring: rangeSchema }, preValidation: host },
    async (request, reply) => {
      return reply.code(200).send(await dashboard.occupancy(request.account!.id, request.query));
    },
  );

  // Blocks the nights on every listing named, and answers each listing's calendar of the range, in the order named.
  app.post<{ Body: BulkNights }>(
    '/hosts/me/block',
    { schema: { body: bulkBlockSchema }, preValidation: host },
    async (request, reply) => {
      const hostId = request.account!.id;
      const { listingIds, from, to } = request.body;
      await listings.blockNightsOf(listingIds, hostId, { from, to });
      return reply.code(200).send(
        await Promise.all(
          listingIds.map(async listingId => ({
            listingId,
            calendar: await listings.calendar(listingId, hostId, { from, to }),
          })),
        ),
      );
    },
  );

  // Sets the season's price on every listing named, and answers each listing's prices of the range, in the order named.
  app.post<{ Body: BulkNights & Pick<SeasonalPriceInput, 'nightlyPrice'> }>(
    '/hosts/me/seasonal-prices',
    { schema: { body: bulkSeasonalPriceSchema }, preValidation: host },
    async (request, reply) => {
      const { listingIds, from, to, nightlyPrice } = request.body;
      return reply
        .code(200)
        .send(await listings.setSeasonalPricesOf(listingIds, request.account!.id, { from, to, nightlyPrice }));
    },
  );
}
