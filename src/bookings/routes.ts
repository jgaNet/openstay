import { FastifyInstance } from 'fastify';
import { requireAccountId } from '../auth';
import { Database } from '../database';
import { bodyOf, stringField } from '../http';
import { bookingsOf, bookingsOfListing, bookQuote, findBooking, idempotencyKeyOf } from './bookings';

type WithId = { Params: { id: string } };

export function bookingRoutes(db: Database) {
  return async (app: FastifyInstance) => {
    app.post('/bookings', async (request, reply) => {
      const travellerId = requireAccountId(db, request);
      const idempotencyKey = idempotencyKeyOf(request.headers['idempotency-key']);
      const quoteId = stringField(bodyOf(request), 'quoteId');
      const { id, created } = bookQuote(db, travellerId, quoteId, { idempotencyKey });
      return reply.status(created ? 201 : 200).send({ id });
    });

    app.get('/bookings/mine', async request => bookingsOf(db, requireAccountId(db, request)));

    app.get<WithId>('/bookings/:id', async request =>
      findBooking(db, request.params.id, requireAccountId(db, request)),
    );

    app.get<WithId>('/listings/:id/bookings', async request =>
      bookingsOfListing(db, request.params.id, requireAccountId(db, request)),
    );
  };
}
