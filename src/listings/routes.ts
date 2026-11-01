import { FastifyInstance, FastifyRequest } from 'fastify';
import { accountIdOf, requireAccountId } from '../auth';
import { Database } from '../database';
import { badRequest, bodyOf, numberField, stringField } from '../http';
import {
  createListing,
  describeListing,
  findListing,
  ListingDescription,
  ListingMove,
  listingsOf,
  moveListing,
} from './listings';
import {
  blockNights,
  calendarOf,
  NightRange,
  rangeOf,
  setBookingMode,
  setStayLimits,
  setTouristTax,
  unblockNights,
} from './calendar';
import { parameter, searchListings, searchOf } from './search';

function descriptionOf(request: FastifyRequest): ListingDescription {
  const body = bodyOf(request);
  return {
    title: stringField(body, 'title'),
    city: stringField(body, 'city'),
    capacity: numberField(body, 'capacity'),
    nightlyPrice: numberField(body, 'nightlyPrice'),
    cleaningFee: numberField(body, 'cleaningFee'),
    cancellationPolicy: stringField(body, 'cancellationPolicy'),
  };
}

function bodyRangeOf(request: FastifyRequest): NightRange {
  const body = bodyOf(request);
  return rangeOf(stringField(body, 'from'), stringField(body, 'to'));
}

function queryRangeOf(request: FastifyRequest): NightRange {
  const query = request.query as Record<string, unknown>;
  const from = parameter(query, 'from');
  const to = parameter(query, 'to');
  if (from === undefined) throw badRequest('from is required');
  if (to === undefined) throw badRequest('to is required');
  return rangeOf(from, to);
}

type WithId = { Params: { id: string } };

export function listingRoutes(db: Database) {
  return async (app: FastifyInstance) => {
    app.post('/listings', async (request, reply) => {
      const hostId = requireAccountId(db, request);
      const id = createListing(db, hostId, descriptionOf(request));
      return reply.status(201).send({ id });
    });

    app.get('/listings', async request => searchListings(db, searchOf(request.query as Record<string, unknown>)));

    app.get('/listings/mine', async request => listingsOf(db, requireAccountId(db, request)));

    app.get<WithId>('/listings/:id', async request => findListing(db, request.params.id, accountIdOf(db, request)));

    app.put<WithId>('/listings/:id', async (request, reply) => {
      const accountId = requireAccountId(db, request);
      describeListing(db, request.params.id, accountId, descriptionOf(request));
      return reply.status(204).send();
    });

    for (const move of ['publish', 'suspend', 'archive'] as const satisfies ListingMove[]) {
      app.post<WithId>(`/listings/:id/${move}`, async (request, reply) => {
        moveListing(db, request.params.id, requireAccountId(db, request), move);
        return reply.status(204).send();
      });
    }

    app.post<WithId>('/listings/:id/block', async (request, reply) => {
      const accountId = requireAccountId(db, request);
      blockNights(db, request.params.id, accountId, bodyRangeOf(request));
      return reply.status(204).send();
    });

    app.post<WithId>('/listings/:id/unblock', async (request, reply) => {
      const accountId = requireAccountId(db, request);
      unblockNights(db, request.params.id, accountId, bodyRangeOf(request));
      return reply.status(204).send();
    });

    app.put<WithId>('/listings/:id/stay-limits', async (request, reply) => {
      const accountId = requireAccountId(db, request);
      const body = bodyOf(request);
      setStayLimits(db, request.params.id, accountId, numberField(body, 'minNights'), numberField(body, 'maxNights'));
      return reply.status(204).send();
    });

    app.put<WithId>('/listings/:id/tourist-tax', async (request, reply) => {
      const accountId = requireAccountId(db, request);
      setTouristTax(db, request.params.id, accountId, numberField(bodyOf(request), 'perGuestPerNight'));
      return reply.status(204).send();
    });

    app.put<WithId>('/listings/:id/booking-mode', async (request, reply) => {
      const accountId = requireAccountId(db, request);
      setBookingMode(db, request.params.id, accountId, stringField(bodyOf(request), 'mode'));
      return reply.status(204).send();
    });

    app.get<WithId>('/listings/:id/calendar', async request =>
      calendarOf(db, request.params.id, accountIdOf(db, request), queryRangeOf(request)),
    );
  };
}
