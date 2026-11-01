import { FastifyReply, FastifyRequest } from 'fastify';

import { CommandEvent, Exception, NotAllowedException, NotFoundException } from '@Architecture/Domain';
import { Module } from '@Architecture/Application';

import {
  ArchiveListingCommandEvent,
  DeclareTouristTaxCommandEvent,
  DescribeListingCommandEvent,
  DraftListingCommandEvent,
  ListingDescriptionPayload,
  PublishListingCommandEvent,
  SetBookingModeCommandEvent,
  SetStayLimitsCommandEvent,
  SuspendListingCommandEvent,
} from '@Contexts/Listings/Application/Commands';
import { GetListingQueryHandler, GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries';

type ById = { Params: { id: string } };

export class FastifyListingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** `202 { operationId }`: the outcome, and `{ id }` of the new listing as its result, are read at the operation. */
  async draftListing(req: FastifyRequest<{ Body: ListingDescriptionPayload }>, reply: FastifyReply) {
    return this.send(reply, req, DraftListingCommandEvent.set(this.description(req.body)));
  }

  async describeListing(req: FastifyRequest<ById & { Body: ListingDescriptionPayload }>, reply: FastifyReply) {
    return this.send(
      reply,
      req,
      DescribeListingCommandEvent.set({ listingId: req.params.id, ...this.description(req.body) }),
    );
  }

  async publishListing(req: FastifyRequest<ById>, reply: FastifyReply) {
    return this.send(reply, req, PublishListingCommandEvent.set({ listingId: req.params.id }));
  }

  async suspendListing(req: FastifyRequest<ById>, reply: FastifyReply) {
    return this.send(reply, req, SuspendListingCommandEvent.set({ listingId: req.params.id }));
  }

  async archiveListing(req: FastifyRequest<ById>, reply: FastifyReply) {
    return this.send(reply, req, ArchiveListingCommandEvent.set({ listingId: req.params.id }));
  }

  async setStayLimits(
    req: FastifyRequest<ById & { Body: { minNights: number; maxNights: number } }>,
    reply: FastifyReply,
  ) {
    const { minNights, maxNights } = req.body;
    return this.send(reply, req, SetStayLimitsCommandEvent.set({ listingId: req.params.id, minNights, maxNights }));
  }

  async declareTouristTax(req: FastifyRequest<ById & { Body: { perGuestPerNight: number } }>, reply: FastifyReply) {
    const { perGuestPerNight } = req.body;
    return this.send(reply, req, DeclareTouristTaxCommandEvent.set({ listingId: req.params.id, perGuestPerNight }));
  }

  async setBookingMode(req: FastifyRequest<ById & { Body: { mode: string } }>, reply: FastifyReply) {
    return this.send(reply, req, SetBookingModeCommandEvent.set({ listingId: req.params.id, mode: req.body.mode }));
  }

  async getListing(req: FastifyRequest<ById>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetListingQueryHandler).handle(req.params, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async getMyListings(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyListingsQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private description(body: ListingDescriptionPayload): ListingDescriptionPayload {
    const { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy } = body;
    return { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy };
  }

  private send(reply: FastifyReply, req: FastifyRequest, command: CommandEvent<unknown>) {
    const operation = req.executionContext.eventBus.publish(command, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else reply.code(400);

    return { message: error.message };
  }
}
