import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { Bookings, idempotencyKeyFrom } from './bookings';

export function registerBookingRoutes(server: FastifyInstance, accounts: Accounts, bookings: Bookings): void {
  const signIn = (authorization: string | undefined, message: string) =>
    signedInAccount(accounts, authorization, message);

  server.post('/bookings', async (request, reply) => {
    const actor = await signIn(request.headers.authorization, 'sign in to book a stay');
    const key = idempotencyKeyFrom(request.headers['idempotency-key']);
    const id = await bookings.create(actor, request.body, key);
    return reply.code(201).send({ id });
  });

  server.post('/bookings/:id/accept', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to accept a booking');
    return reply.code(200).send(await bookings.accept(actor, id));
  });

  server.post('/bookings/:id/decline', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to decline a booking');
    return reply.code(200).send(await bookings.decline(actor, id));
  });

  server.post('/bookings/:id/cancel', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to cancel a booking');
    return reply.code(200).send(await bookings.cancel(actor, id));
  });

  server.post('/bookings/:id/change-dates', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to change a booking’s dates');
    return reply.code(200).send(await bookings.changeDates(actor, id, request.body));
  });

  // Registered before `/bookings/:id`, so `mine` is never taken for an id.
  server.get('/bookings/mine', async (request, reply) => {
    const actor = await signIn(request.headers.authorization, 'sign in to see your bookings');
    return reply.code(200).send(await bookings.listMine(actor));
  });

  server.get('/bookings/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to read a booking');
    return reply.code(200).send(await bookings.read(actor, id));
  });

  server.get('/bookings/:id/history', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to read a booking’s history');
    return reply.code(200).send(await bookings.history(actor, id));
  });

  server.get('/bookings/:id/conditions', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to read a booking’s conditions');
    return reply.code(200).send(await bookings.conditions(actor, id));
  });

  server.get('/listings/:id/bookings', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signIn(request.headers.authorization, 'sign in to see a listing’s bookings');
    return reply.code(200).send(await bookings.listForListing(actor, id));
  });
}
