import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPricingController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/FastifyPricingController';
import {
  ActionResSchema,
  ClearSeasonalPricesBodySchema,
  CreatePromotionCodeBodySchema,
  GetNightlyPricesQuerySchema,
  GetNightlyPricesResSchema,
  GetPromotionCodesResSchema,
  SetDiscountsBodySchema,
  SetNightlyPricesBodySchema,
  SetExtraGuestFeeBodySchema,
  SetLastMinuteDiscountBodySchema,
  SetSeasonalPriceBodySchema,
  SetSeasonalPricesBodySchema,
} from '@Contexts/Pricing/Presentation/API/REST/Routes/pricing.routes.schema';

/** Mounted at the root: the prices of a listing, each route writes its full path (ADR 16, ADR 45). */
export const pricingRoutes = function (
  fastify: FastifyInstance,
  { pricingModule }: { pricingModule: Module },
  done: () => void,
) {
  const controller = new FastifyPricingController({ module: pricingModule });

  fastify.post(
    '/listings/:id/seasonal-prices',
    { schema: { tags: ['listings'], body: SetSeasonalPriceBodySchema, response: ActionResSchema } },
    controller.setSeasonalPrice.bind(controller),
  );

  fastify.post(
    '/hosts/me/seasonal-prices',
    { schema: { tags: ['hosts'], body: SetSeasonalPricesBodySchema, response: ActionResSchema } },
    controller.setSeasonalPrices.bind(controller),
  );

  fastify.post(
    '/listings/:id/seasonal-prices/clear',
    { schema: { tags: ['listings'], body: ClearSeasonalPricesBodySchema, response: ActionResSchema } },
    controller.clearSeasonalPrices.bind(controller),
  );

  fastify.put(
    '/listings/:id/prices',
    { schema: { tags: ['listings'], body: SetNightlyPricesBodySchema, response: ActionResSchema } },
    controller.setNightlyPrices.bind(controller),
  );

  fastify.put(
    '/listings/:id/discounts',
    { schema: { tags: ['listings'], body: SetDiscountsBodySchema, response: ActionResSchema } },
    controller.setDiscounts.bind(controller),
  );

  fastify.put(
    '/listings/:id/extra-guests',
    { schema: { tags: ['listings'], body: SetExtraGuestFeeBodySchema, response: ActionResSchema } },
    controller.setExtraGuestFee.bind(controller),
  );

  fastify.put(
    '/listings/:id/last-minute',
    { schema: { tags: ['listings'], body: SetLastMinuteDiscountBodySchema, response: ActionResSchema } },
    controller.setLastMinuteDiscount.bind(controller),
  );

  fastify.post(
    '/listings/:id/codes',
    { schema: { tags: ['listings'], body: CreatePromotionCodeBodySchema, response: ActionResSchema } },
    controller.createPromotionCode.bind(controller),
  );

  fastify.get(
    '/listings/:id/codes',
    { schema: { tags: ['listings'], response: GetPromotionCodesResSchema } },
    controller.listPromotionCodes.bind(controller),
  );

  fastify.get(
    '/listings/:id/prices',
    { schema: { tags: ['listings'], querystring: GetNightlyPricesQuerySchema, response: GetNightlyPricesResSchema } },
    controller.nightlyPrices.bind(controller),
  );

  done();
};
