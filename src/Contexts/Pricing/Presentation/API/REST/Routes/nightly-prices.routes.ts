import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { NightlyPricesController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/NightlyPricesController';
import { NightlyPricesBodySchema } from '@Contexts/Pricing/Presentation/API/REST/Routes/nightly-prices.routes.schema';

export const nightlyPricesRoutes = function (
  fastify: FastifyInstance,
  { pricingModule }: { pricingModule: Module },
  done: () => void,
) {
  const controller = new NightlyPricesController({ module: pricingModule });

  fastify.put(
    '/listings/:id/prices',
    { schema: { tags: ['pricing'], body: NightlyPricesBodySchema } },
    controller.setNightlyPrices.bind(controller),
  );

  done();
};
