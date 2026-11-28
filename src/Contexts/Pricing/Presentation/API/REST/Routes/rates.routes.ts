import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyRatesController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/FastifyRatesController';
import {
  GetRatesResSchema,
  SetRatesBodySchema,
  SetRatesResSchema,
} from '@Contexts/Pricing/Presentation/API/REST/Routes/rates.routes.schema';

/** Mounted at the root, with the full paths: the exchange rates, set by an administrator and read by anyone (feature 88). */
export const ratesRoutes = function (
  fastify: FastifyInstance,
  { pricingModule }: { pricingModule: Module },
  done: () => void,
) {
  const controller = new FastifyRatesController({ module: pricingModule });

  fastify.put(
    '/admin/rates',
    { schema: { tags: ['rates'], body: SetRatesBodySchema, response: SetRatesResSchema } },
    controller.set.bind(controller),
  );

  fastify.get('/rates', { schema: { tags: ['rates'], response: GetRatesResSchema } }, controller.get.bind(controller));

  done();
};
