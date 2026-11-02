import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { LastMinuteDiscountController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/LastMinuteDiscountController';
import { LastMinuteBodySchema } from '@Contexts/Pricing/Presentation/API/REST/Routes/last-minute.routes.schema';

export const lastMinuteRoutes = function (
  fastify: FastifyInstance,
  { pricingModule }: { pricingModule: Module },
  done: () => void,
) {
  const controller = new LastMinuteDiscountController({ module: pricingModule });

  fastify.put(
    '/listings/:id/last-minute',
    { schema: { tags: ['pricing'], body: LastMinuteBodySchema } },
    controller.setLastMinuteDiscount.bind(controller),
  );

  done();
};
