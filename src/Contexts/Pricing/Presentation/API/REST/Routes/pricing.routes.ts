import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPricingController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/FastifyPricingController';
import {
  AcceptedResSchema,
  ExtraGuestsBodySchema,
  LastMinuteBodySchema,
  ListingParamsSchema,
  NightlyPricesBodySchema,
  PromotionCodeBodySchema,
  PromotionCodeListSchema,
} from '@Contexts/Pricing/Presentation/API/REST/Routes/pricing.routes.schema';

/** The prices of a listing under /v1/listings/:id: changes are commands answered 202; a listing's codes are read at once. */
export const pricingRoutes = function (
  fastify: FastifyInstance,
  { pricingModule }: { pricingModule: Module },
  done: () => void,
) {
  const controller = new FastifyPricingController({ module: pricingModule });

  fastify.put(
    '/listings/:id/extra-guests',
    {
      schema: {
        tags: ['pricing'],
        params: ListingParamsSchema,
        body: ExtraGuestsBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setExtraGuests.bind(controller),
  );

  fastify.put(
    '/listings/:id/last-minute',
    {
      schema: {
        tags: ['pricing'],
        params: ListingParamsSchema,
        body: LastMinuteBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setLastMinuteDiscount.bind(controller),
  );

  fastify.put(
    '/listings/:id/prices',
    {
      schema: {
        tags: ['pricing'],
        params: ListingParamsSchema,
        body: NightlyPricesBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setNightlyPrices.bind(controller),
  );

  fastify.post(
    '/listings/:id/codes',
    {
      schema: {
        tags: ['pricing'],
        params: ListingParamsSchema,
        body: PromotionCodeBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.createPromotionCode.bind(controller),
  );

  fastify.get(
    '/listings/:id/codes',
    {
      schema: {
        tags: ['pricing'],
        params: ListingParamsSchema,
        response: PromotionCodeListSchema,
      },
    },
    controller.listPromotionCodes.bind(controller),
  );

  done();
};
