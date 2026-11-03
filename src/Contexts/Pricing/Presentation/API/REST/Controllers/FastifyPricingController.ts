import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ClearSeasonalPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandEvent';
import { SetDiscountsCommandEvent } from '@Contexts/Pricing/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';
import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';
import { CreatePromotionCodeCommandEvent } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandEvent';
import { GetPromotionCodesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetPromotionCodes/GetPromotionCodesQueryHandler';
import { SetNightlyPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandEvent';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Pricing/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Pricing/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { GetNightlyPricesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetNightlyPrices/GetNightlyPricesQueryHandler';

/** The prices of a listing: a command is accepted at once and its outcome followed by the operation; a read answers now. */
export class FastifyPricingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once: every night named takes its price, or none does; a night that is past, given twice or below the floor is the operation's error. */
  async setNightlyPrices(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { prices: { date: string; nightlyPrice: number }[] };
    }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetNightlyPricesCommandEvent.set({ listingId: req.params.id, prices: req.body.prices }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: every listing named takes the season, or none does; a listing the caller does not own is the operation's error. */
  async setSeasonalPrice(
    req: FastifyRequest<{ Params: { id: string }; Body: { from: string; to: string; nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetSeasonalPriceCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: every listing named takes the season, or none does; a listing the caller does not own is the operation's error. */
  async setSeasonalPrices(
    req: FastifyRequest<{ Body: { listingIds: string[]; from: string; to: string; nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetSeasonalPriceInListingsCommandEvent.set({ ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: each discount is checked by the domain when the operation runs; a percentage it does not hold is its error. */
  async setDiscounts(
    req: FastifyRequest<{ Params: { id: string }; Body: { weeklyPercent: number; monthlyPercent: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetDiscountsCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the range is checked by the domain when the operation runs; a range it does not hold is its error. */
  async clearSeasonalPrices(
    req: FastifyRequest<{ Params: { id: string }; Body: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      ClearSeasonalPricesCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the guests and the fee are checked by the domain when the operation runs; a value it does not hold is its error. */
  async setExtraGuestFee(
    req: FastifyRequest<{ Params: { id: string }; Body: { fromGuests: number; perGuestPerNight: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetExtraGuestFeeCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the days and the percentage are checked by the domain when the operation runs; a value it does not hold is its error. */
  async setLastMinuteDiscount(
    req: FastifyRequest<{ Params: { id: string }; Body: { withinDays: number; percent: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetLastMinuteDiscountCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the name, the percentage and the uses are checked by the domain when the operation runs; the id of the code is its result. */
  async createPromotionCode(
    req: FastifyRequest<{ Params: { id: string }; Body: { code: string; percent: number; uses: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      CreatePromotionCodeCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** The codes of a listing, the host or a manager of its organisation only; anyone else, and a listing that is not there, is a 404. */
  async listPromotionCodes(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetPromotionCodesQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** A listing the caller may not see answers 404, the same as one that is not there; a range it does not hold is a 400 that names the rule. */
  async nightlyPrices(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    const result = await this.#module
      .getQuery(GetNightlyPricesQueryHandler)
      .handle({ listingId: req.params.id, from: req.query.from, to: req.query.to }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }
}
