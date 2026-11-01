import { FastifyReply, FastifyRequest } from 'fastify';

import { CommandEvent, Exception, NotFoundException } from '@Architecture/Domain';
import { Module } from '@Architecture/Application';

import { BlockNightsCommandEvent, UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries';

type ById = { Params: { id: string } };
type Range = { from: string; to: string };

export class FastifyCalendarController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** `202 { operationId }`: whether the nights were blocked is read at the operation. */
  async blockNights(req: FastifyRequest<ById & { Body: Range }>, reply: FastifyReply) {
    const { from, to } = req.body;
    return this.send(reply, req, BlockNightsCommandEvent.set({ listingId: req.params.id, from, to }));
  }

  async unblockNights(req: FastifyRequest<ById & { Body: Range }>, reply: FastifyReply) {
    const { from, to } = req.body;
    return this.send(reply, req, UnblockNightsCommandEvent.set({ listingId: req.params.id, from, to }));
  }

  /** `200 [ { date, available } ]`; `404` for a listing the caller cannot see; `400` for a range that is none. */
  async getCalendar(req: FastifyRequest<ById & { Querystring: { from?: string; to?: string } }>, reply: FastifyReply) {
    const { from, to } = req.query;
    const result = await this.#module
      .getQuery(GetCalendarQueryHandler)
      .handle({ listingId: req.params.id, from, to }, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private send(reply: FastifyReply, req: FastifyRequest, command: CommandEvent<unknown>) {
    const operation = req.executionContext.eventBus.publish(command, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  private refuse(reply: FastifyReply, error: Exception) {
    reply.code(error instanceof NotFoundException ? 404 : 400);
    return { message: error.message, type: error.type };
  }
}
