import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { LinkOutsideCalendarsCommandEvent } from '@Contexts/Booking/Application/Commands/LinkOutsideCalendars/LinkOutsideCalendarsCommandEvent';
import { GetImportedCalendarsQueryHandler } from '@Contexts/Booking/Application/Queries/GetImportedCalendars/GetImportedCalendarsQueryHandler';

export class FastifyImportedCalendarsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once: too many addresses, one that is not http(s), or a caller who does not act for the host is the operation's error. */
  async link(req: FastifyRequest<{ Params: { id: string }; Body: { urls: string[] } }>, reply: FastifyReply) {
    return reply.acceptCommand(LinkOutsideCalendarsCommandEvent.set({ listingId: req.params.id, urls: req.body.urls }));
  }

  /** A caller nobody signed in is a 401; a listing the caller may not read is a 404, the same as one that is not there. */
  async list(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetImportedCalendarsQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }
}
