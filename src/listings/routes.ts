import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { currentAccount, signedInAccount } from '../accounts/authentication';
import { HttpError } from '../http';
import { Listings, parseSearch } from './listings';

export function registerListingRoutes(server: FastifyInstance, accounts: Accounts, listings: Listings): void {
  const signIn = (authorization: string | undefined) =>
    signedInAccount(accounts, authorization, 'sign in to manage listings');

  // Anyone may search, signed in or not, so the Authorization header is not read here.
  server.get('/listings', async (request, reply) => {
    const search = parseSearch(request.query as Record<string, unknown>);
    return reply.code(200).send(listings.search(search));
  });

  server.post('/listings', async (request, reply) => {
    const id = listings.create(signIn(request.headers.authorization), request.body);
    return reply.code(201).send({ id });
  });

  // Registered before `/listings/:id`, so `mine` is never taken for an id.
  server.get('/listings/mine', async (request, reply) => {
    return reply.code(200).send(listings.listMine(signIn(request.headers.authorization)));
  });

  server.get('/listings/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewer = currentAccount(accounts, request.headers.authorization);
    const listing = listings.findReadable(id, viewer);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    return reply.code(200).send(listing);
  });

  server.put('/listings/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const listing = listings.replace(signIn(request.headers.authorization), id, request.body);
    return reply.code(200).send(listing);
  });

  server.post('/listings/:id/publish', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.publish(signIn(request.headers.authorization), id));
  });

  server.post('/listings/:id/suspend', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.suspend(signIn(request.headers.authorization), id));
  });

  server.post('/listings/:id/archive', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.archive(signIn(request.headers.authorization), id));
  });

  server.post('/listings/:id/block', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.blockNights(signIn(request.headers.authorization), id, request.body));
  });

  server.post('/listings/:id/unblock', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.unblockNights(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/stay-limits', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setStayLimits(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/booking-mode', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setBookingMode(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/tourist-tax', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setTouristTax(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/discounts', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setDiscounts(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/amenities', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setAmenities(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/location', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setLocation(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/booking-window', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setBookingWindow(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/arrival-days', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setArrivalDays(signIn(request.headers.authorization), id, request.body));
  });

  server.put('/listings/:id/house-rules', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setHouseRules(signIn(request.headers.authorization), id, request.body));
  });

  server.post('/listings/:id/seasonal-prices', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.setSeason(signIn(request.headers.authorization), id, request.body));
  });

  server.post('/listings/:id/seasonal-prices/clear', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(listings.clearSeasons(signIn(request.headers.authorization), id, request.body));
  });

  // Whoever may see the listing reads its prices, so a bad token is refused but no token is not.
  server.get('/listings/:id/prices', async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewer = currentAccount(accounts, request.headers.authorization);
    return reply.code(200).send(listings.prices(id, viewer, request.query as Record<string, unknown>));
  });

  // Whoever may see the listing reads its calendar, so a bad token is refused but no token is not.
  server.get('/listings/:id/calendar', async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewer = currentAccount(accounts, request.headers.authorization);
    return reply.code(200).send(listings.calendar(id, viewer, request.query as Record<string, unknown>));
  });
}
