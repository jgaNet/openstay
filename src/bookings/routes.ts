import { FastifyInstance } from 'fastify';
import { requireAccountId } from '../auth';
import { Database } from '../database';
import { bodyOf, stringField } from '../http';
import { NoticeSender } from '../notifications/notices';
import {
  bookingHistory,
  bookingsOf,
  bookingsOfListing,
  bookQuote,
  cancelBooking,
  decideRequest,
  findBooking,
  idempotencyKeyOf,
} from './bookings';

type WithId = { Params: { id: string } };

export function bookingRoutes(
  db: Database,
  { requestTtlSeconds, notices }: { requestTtlSeconds: number; notices?: NoticeSender },
) {
  return async (app: FastifyInstance) => {
    app.post('/bookings', async (request, reply) => {
      const travellerId = requireAccountId(db, request);
      const idempotencyKey = idempotencyKeyOf(request.headers['idempotency-key']);
      const quoteId = stringField(bodyOf(request), 'quoteId');
      const { id, created } = bookQuote(db, travellerId, quoteId, {
        idempotencyKey,
        requestTtlSeconds,
        notify: notices !== undefined,
      });
      if (created) notices?.wake();
      return reply.status(created ? 201 : 200).send({ id });
    });

    app.get('/bookings/mine', async request => bookingsOf(db, requireAccountId(db, request)));

    app.get<WithId>('/bookings/:id', async request =>
      findBooking(db, request.params.id, requireAccountId(db, request)),
    );

    app.get<WithId>('/bookings/:id/history', async request =>
      bookingHistory(db, request.params.id, requireAccountId(db, request)),
    );

    app.post<WithId>('/bookings/:id/accept', async request =>
      decideRequest(db, request.params.id, requireAccountId(db, request), 'accept'),
    );

    app.post<WithId>('/bookings/:id/decline', async request =>
      decideRequest(db, request.params.id, requireAccountId(db, request), 'decline'),
    );

    app.post<WithId>('/bookings/:id/cancel', async request =>
      cancelBooking(db, request.params.id, requireAccountId(db, request)),
    );

    app.get<WithId>('/listings/:id/bookings', async request =>
      bookingsOfListing(db, request.params.id, requireAccountId(db, request)),
    );
  };
}
