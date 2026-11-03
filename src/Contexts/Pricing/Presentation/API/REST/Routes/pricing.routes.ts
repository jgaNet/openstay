import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPricingController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/FastifyPricingController';
import {
  AcceptedResSchema,
  ExtraGuestsBodySchema,
  LastMinuteBodySchema,
  ListingParamsSchema,
} from '@Contexts/Pricing/Presentation/API/REST/Routes/pricing.routes.schema';

/** The prices of a listing under /v1/listings/:id: changes are commands answered 202. */
export const pricingRoutes = function (fastify: FastifyInstance, _: { pricingModule: Module }, done: () => void) {
  const controller = new FastifyPricingController();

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

  done();
};
