import { FastifyInstance } from 'fastify';
import { requireAccountId } from '../auth';
import { Database } from '../database';
import { bodyOf, numberField, stringField } from '../http';
import { createQuote, findQuote } from './quotes';

export function quoteRoutes(db: Database, { ttlSeconds }: { ttlSeconds: number }) {
  return async (app: FastifyInstance) => {
    app.post('/quotes', async (request, reply) => {
      const travellerId = requireAccountId(db, request);
      const body = bodyOf(request);
      const id = createQuote(
        db,
        travellerId,
        {
          listingId: stringField(body, 'listingId'),
          checkIn: stringField(body, 'checkIn'),
          checkOut: stringField(body, 'checkOut'),
          guests: numberField(body, 'guests'),
        },
        { ttlSeconds },
      );
      return reply.status(201).send({ id });
    });

    app.get<{ Params: { id: string } }>('/quotes/:id', async request =>
      findQuote(db, request.params.id, requireAccountId(db, request)),
    );
  };
}
