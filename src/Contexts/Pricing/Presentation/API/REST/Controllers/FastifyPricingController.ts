import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotAllowedException, NotFoundException } from '@Architecture/Domain';

import { CreatePromotionCodeCommandEvent } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandEvent';
import { GetPromotionCodesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetPromotionCodes/GetPromotionCodesQueryHandler';
import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';
import { SetNightlyPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandEvent';
import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';

type IdParams = { Params: { id: string } };

/** Pricing's HTTP face: every change is a command answered 202 with its operation id; a listing's codes are read as a query. */
export class FastifyPricingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async setExtraGuests(
    req: FastifyRequest<IdParams & { Body: { fromGuests: number; perGuestPerNight: number } }>,
    reply: FastifyReply,
  ) {
    const { fromGuests, perGuestPerNight } = req.body;
    return this.accept(
      reply,
      SetExtraGuestFeeCommandEvent.set({ listingId: req.params.id, fromGuests, perGuestPerNight }),
      req,
    );
  }

  async setLastMinuteDiscount(
    req: FastifyRequest<IdParams & { Body: { withinDays: number; percent: number } }>,
    reply: FastifyReply,
  ) {
    const { withinDays, percent } = req.body;
    return this.accept(
      reply,
      SetLastMinuteDiscountCommandEvent.set({ listingId: req.params.id, withinDays, percent }),
      req,
    );
  }

  async setNightlyPrices(
    req: FastifyRequest<IdParams & { Body: { prices: { date: string; nightlyPrice: number }[] } }>,
    reply: FastifyReply,
  ) {
    const prices = req.body.prices.map(({ date, nightlyPrice }) => ({ date, nightlyPrice }));
    return this.accept(reply, SetNightlyPricesCommandEvent.set({ listingId: req.params.id, prices }), req);
  }

  async createPromotionCode(
    req: FastifyRequest<IdParams & { Body: { code: string; percent: number; uses: number } }>,
    reply: FastifyReply,
  ) {
    const { code, percent, uses } = req.body;
    return this.accept(
      reply,
      CreatePromotionCodeCommandEvent.set({ listingId: req.params.id, code, percent, uses }),
      req,
    );
  }

  /** The codes of a listing, in the order they were created, with their uses left, for the host who may create them. */
  async listPromotionCodes(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetPromotionCodesQueryHandler)
      .handle(req.params.id, req.executionContext);

    if (result.isFailure()) {
      const code =
        result.error instanceof NotAllowedException ? 401 : result.error instanceof NotFoundException ? 404 : 400;
      return reply.code(code).send({ message: result.error.message });
    }
    return result.data;
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
