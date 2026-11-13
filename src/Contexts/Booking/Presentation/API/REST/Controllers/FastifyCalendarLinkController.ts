import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { RotateCalendarLinkCommandEvent } from '@Contexts/Booking/Application/Commands/RotateCalendarLink/RotateCalendarLinkCommandEvent';
import { GetCalendarLinkQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendarLink/GetCalendarLinkQueryHandler';
import { ExportCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/ExportCalendar/ExportCalendarQueryHandler';
import { renderCalendarFile } from '@Contexts/Booking/Domain/Calendar/CalendarFile';

/** The address a calendar is read at, from the server's root: the API prefix is where the routes are mounted. */
export const calendarUrl = (secret: string) => `/v1/calendars/${secret}.ics`;

export class FastifyCalendarLinkController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** A caller nobody signed in is a 401; a listing the caller may not manage is a 404, the same as one that is not there. */
  async getLink(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetCalendarLinkQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return { url: calendarUrl(result.data.secret) };
  }

  /** Answered at once with the new address; the old one reads nothing from then on. */
  async rotateLink(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(RotateCalendarLinkCommandEvent.set({ listingId: req.params.id }), {
      present: result => ({ url: calendarUrl((result as { secret: string }).secret) }),
    });
  }

  /** The calendar file of the address, as text; an address that is not a listing's is a 404. No sign-in is asked. */
  async exportFile(req: FastifyRequest<{ Params: { secret: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(ExportCalendarQueryHandler)
      .handle({ secret: req.params.secret }, req.executionContext);

    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return reply.header('content-type', 'text/calendar').send(renderCalendarFile(result.data));
  }
}
