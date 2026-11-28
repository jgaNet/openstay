import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { CloseTicketCommandEvent } from '@Contexts/Support/Application/Commands/CloseTicket/CloseTicketCommandEvent';
import { OpenTicketCommandEvent } from '@Contexts/Support/Application/Commands/OpenTicket/OpenTicketCommandEvent';
import { WriteToTicketCommandEvent } from '@Contexts/Support/Application/Commands/WriteToTicket/WriteToTicketCommandEvent';
import { GetMyTicketsQueryHandler } from '@Contexts/Support/Application/Queries/GetMyTickets/GetMyTicketsQueryHandler';
import { GetTicketQueryHandler } from '@Contexts/Support/Application/Queries/GetTicket/GetTicketQueryHandler';
import { GetTicketsQueryHandler } from '@Contexts/Support/Application/Queries/GetTickets/GetTicketsQueryHandler';

/** Tickets over HTTP (request 74). Each command is answered as request 1 says; a refusal is named by its rule. */
export class FastifyTicketsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Opens a ticket: the operation's result is `{ id }`. */
  async openTicket(req: FastifyRequest<{ Body: { subject: string; text: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(OpenTicketCommandEvent.set({ subject: req.body.subject, text: req.body.text }));
  }

  /** The ticket's account or an administrator writes a message on the ticket: `{ id }` once it is done. */
  async writeToTicket(req: FastifyRequest<{ Params: { id: string }; Body: { text: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(WriteToTicketCommandEvent.set({ ticketId: req.params.id, text: req.body.text }));
  }

  /** The ticket is closed by its account or an administrator: `{ id }` once it is done. */
  async closeTicket(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(CloseTicketCommandEvent.set({ ticketId: req.params.id }));
  }

  /** One ticket, read by its account and the administrators. */
  async getTicket(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetTicketQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  /** The signed-in account's own tickets, the most recently opened first. */
  async listMyTickets(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetMyTicketsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  /** The administrators' listing, the oldest first, of every status or of the one given. */
  async listAllTickets(req: FastifyRequest<{ Querystring: { status?: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetTicketsQueryHandler)
      .handle({ status: req.query.status }, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  #status(type: string): number {
    return type === 'NotAllowed' ? 403 : type === 'NotFound' ? 404 : 400;
  }
}
