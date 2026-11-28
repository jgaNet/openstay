import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyTicketsController } from '@Contexts/Support/Presentation/API/REST/Controllers/FastifyTicketsController';
import {
  GetTicketResSchema,
  ListTicketsResSchema,
  OpenTicketBodySchema,
  TicketParamsSchema,
  TicketsQuerySchema,
  WriteToTicketBodySchema,
} from '@Contexts/Support/Presentation/API/REST/Routes/tickets.routes.schema';

/** Mounted at the root, with the full path: a ticket, its messages and its closing, and the administrators' listing (request 74). */
export const ticketRoutes = function (
  fastify: FastifyInstance,
  { supportModule }: { supportModule: Module },
  done: () => void,
) {
  const tickets = new FastifyTicketsController({ module: supportModule });

  fastify.post(
    '/support/tickets',
    { schema: { tags: ['support'], body: OpenTicketBodySchema } },
    tickets.openTicket.bind(tickets),
  );

  fastify.get(
    '/support/tickets/mine',
    { schema: { tags: ['support'], response: ListTicketsResSchema } },
    tickets.listMyTickets.bind(tickets),
  );

  fastify.get(
    '/support/tickets/:id',
    { schema: { tags: ['support'], params: TicketParamsSchema, response: GetTicketResSchema } },
    tickets.getTicket.bind(tickets),
  );

  fastify.post(
    '/support/tickets/:id/messages',
    { schema: { tags: ['support'], params: TicketParamsSchema, body: WriteToTicketBodySchema } },
    tickets.writeToTicket.bind(tickets),
  );

  fastify.post(
    '/support/tickets/:id/close',
    { schema: { tags: ['support'], params: TicketParamsSchema } },
    tickets.closeTicket.bind(tickets),
  );

  fastify.get(
    '/admin/support/tickets',
    { schema: { tags: ['support'], querystring: TicketsQuerySchema, response: ListTicketsResSchema } },
    tickets.listAllTickets.bind(tickets),
  );

  done();
};
