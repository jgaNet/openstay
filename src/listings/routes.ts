import { FastifyInstance, FastifyRequest } from 'fastify';
import { accountIdOf, requireAccountId } from '../auth';
import { Database } from '../database';
import { bodyOf, numberField, stringField } from '../http';
import {
  createListing,
  describeListing,
  findListing,
  ListingDescription,
  ListingMove,
  listingsOf,
  moveListing,
} from './listings';
import { searchListings, searchOf } from './search';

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
  };
}
