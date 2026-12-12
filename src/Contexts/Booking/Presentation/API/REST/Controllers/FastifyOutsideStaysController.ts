import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { RecordOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/RecordOutsideStay/RecordOutsideStayCommandEvent';
import { CompleteOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CompleteOutsideStay/CompleteOutsideStayCommandEvent';
import { CancelOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CancelOutsideStay/CancelOutsideStayCommandEvent';
import { SetChannelTouristTaxCommandEvent } from '@Contexts/Booking/Application/Commands/SetChannelTouristTax/SetChannelTouristTaxCommandEvent';
import { GetOutsideStaysQueryHandler } from '@Contexts/Booking/Application/Queries/GetOutsideStays/GetOutsideStaysQueryHandler';
import { GetOutsideEarningsQueryHandler } from '@Contexts/Booking/Application/Queries/GetOutsideEarnings/GetOutsideEarningsQueryHandler';
import { GetTouristTaxToDeclareQueryHandler } from '@Contexts/Booking/Application/Queries/GetTouristTaxToDeclare/GetTouristTaxToDeclareQueryHandler';
import { GetChannelTouristTaxesQueryHandler } from '@Contexts/Booking/Application/Queries/GetChannelTouristTaxes/GetChannelTouristTaxesQueryHandler';

type Details = {
  channel?: unknown;
  guestName?: unknown;
  guests?: unknown;
  amount?: unknown;
  currency?: unknown;
  notes?: unknown;
};

/** The stays taken elsewhere over HTTP (the outside-stays storm): a listing's, recorded, completed and cancelled; a host's channels and figures. */
export class FastifyOutsideStaysController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once: a range that makes no sense, a value not allowed, a night not free or a caller not the host is the operation's error. */
  async recordOutsideStay(
    req: FastifyRequest<{ Params: { id: string }; Body: Details & { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(RecordOutsideStayCommandEvent.set({ ...req.body, listingId: req.params.id }));
  }

  /** Accepted at once: a value not allowed, a stay not there or a caller not its host is the operation's error. */
  async completeOutsideStay(req: FastifyRequest<{ Params: { id: string }; Body: Details }>, reply: FastifyReply) {
    return reply.acceptCommand(CompleteOutsideStayCommandEvent.set({ ...(req.body ?? {}), id: req.params.id }));
  }

  /** Accepted at once: an imported stay, a stay not there or a caller not its host is the operation's error. */
  async cancelOutsideStay(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(CancelOutsideStayCommandEvent.set({ id: req.params.id }));
  }

  /** Accepted at once: a channel not in the list, or a caller who is not a host, is the operation's error. */
  async setChannelTouristTax(
    req: FastifyRequest<{ Params: { channel: string }; Body: { collects: boolean } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetChannelTouristTaxCommandEvent.set({ channel: req.params.channel, collects: req.body.collects }),
    );
  }

  /** A caller nobody signed in is a 401; a listing the caller may not read is a 404, the same as one that is not there. */
  async outsideStays(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetOutsideStaysQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }

  async channelTouristTaxes(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetChannelTouristTaxesQueryHandler).handle({}, req.executionContext);
    return this.#answer(result, reply);
  }

  async outsideEarnings(
    req: FastifyRequest<{ Querystring: { year: string; currency?: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetOutsideEarningsQueryHandler)
      .handle({ year: req.query.year, currency: req.query.currency }, req.executionContext);
    return this.#answer(result, reply);
  }

  async touristTaxToDeclare(req: FastifyRequest<{ Querystring: { year: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetTouristTaxToDeclareQueryHandler)
      .handle({ year: req.query.year }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403; a year or a currency that is not one is 400, with the reason. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      return reply.code(result.error.type === 'NotAHost' ? 403 : 400).send({ message: result.error.message });
    }
    return result.data;
  }
}
