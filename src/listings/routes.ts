import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { currentAccount, signedInAccount } from '../accounts/authentication';
import { HttpError } from '../http';
import { Listings, parseSearch } from './listings';
import { PromotionCodes } from './promotion-codes';

export function registerListingRoutes(
  server: FastifyInstance,
  accounts: Accounts,
  listings: Listings,
  promotionCodes: PromotionCodes,
): void {
  const signIn = (authorization: string | undefined) =>
    signedInAccount(accounts, authorization, 'sign in to manage listings');

  // Anyone may search, signed in or not, so the Authorization header is not read here.
  server.get('/listings', async (request, reply) => {
    const search = parseSearch(request.query as Record<string, unknown>);
    return reply.code(200).send(await listings.search(search));
  });

  server.post('/listings', async (request, reply) => {
    const id = await listings.create(await signIn(request.headers.authorization), request.body);
    return reply.code(201).send({ id });
  });

  // Registered before `/listings/:id`, so `mine` is never taken for an id.
  server.get('/listings/mine', async (request, reply) => {
    return reply.code(200).send(await listings.listMine(await signIn(request.headers.authorization)));
  });

  server.get('/listings/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewer = await currentAccount(accounts, request.headers.authorization);
    const listing = await listings.findReadable(id, viewer);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    return reply.code(200).send(listing);
  });

  server.put('/listings/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const listing = await listings.replace(await signIn(request.headers.authorization), id, request.body);
    return reply.code(200).send(listing);
  });

  server.post('/listings/:id/publish', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(await listings.publish(await signIn(request.headers.authorization), id));
  });

  server.post('/listings/:id/suspend', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(await listings.suspend(await signIn(request.headers.authorization), id));
  });

  server.post('/listings/:id/archive', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(await listings.archive(await signIn(request.headers.authorization), id));
  });

  server.post('/listings/:id/block', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.blockNights(await signIn(request.headers.authorization), id, request.body));
  });

  server.post('/listings/:id/unblock', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.unblockNights(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/stay-limits', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setStayLimits(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/booking-mode', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setBookingMode(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/tourist-tax', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setTouristTax(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/discounts', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setDiscounts(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/last-minute', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setLastMinute(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/extra-guests', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setExtraGuests(await signIn(request.headers.authorization), id, request.body));
  });

  server.post('/listings/:id/codes', async (request, reply) => {
    const { id } = request.params as { id: string };
    const created = await promotionCodes.create(await signIn(request.headers.authorization), id, request.body);
    return reply.code(201).send({ id: created });
  });

  server.get('/listings/:id/codes', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(await promotionCodes.list(await signIn(request.headers.authorization), id));
  });

  server.put('/listings/:id/amenities', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setAmenities(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/location', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setLocation(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/booking-window', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setBookingWindow(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/arrival-days', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setArrivalDays(await signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/house-rules', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setHouseRules(await signIn(request.headers.authorization), id, request.body));
  });

  server.post('/listings/:id/seasonal-prices', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setSeason(await signIn(request.headers.authorization), id, request.body));
  });

  // Sets a price for each of many nights at once, all or none. See `Listings.setPrices`.
  server.put('/listings/:id/prices', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.setPrices(await signIn(request.headers.authorization), id, request.body));
  });

  server.post('/listings/:id/seasonal-prices/clear', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply
      .code(200)
      .send(await listings.clearSeasons(await signIn(request.headers.authorization), id, request.body));
  });

  // Whoever may see the listing reads its prices, so a bad token is refused but no token is not.
  server.get('/listings/:id/prices', async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewer = await currentAccount(accounts, request.headers.authorization);
    return reply.code(200).send(await listings.prices(id, viewer, request.query as Record<string, unknown>));
  });

  // Whoever may see the listing reads its calendar, so a bad token is refused but no token is not.
  server.get('/listings/:id/calendar', async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewer = await currentAccount(accounts, request.headers.authorization);
    return reply.code(200).send(await listings.calendar(id, viewer, request.query as Record<string, unknown>));
  });
}
