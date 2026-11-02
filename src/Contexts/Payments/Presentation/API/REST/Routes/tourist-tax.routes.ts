import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { TouristTaxController } from '@Contexts/Payments/Presentation/API/REST/Controllers/TouristTaxController';
import {
  TouristTaxQuerySchema,
  TouristTaxResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/tourist-tax.routes.schema';

/** The tourist tax the signed-in host collected per city over a month (docs/adr/0040-tourist-tax-collected.md). */
export const touristTaxRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new TouristTaxController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/tourist-tax',
    { schema: { tags: ['payments'], querystring: TouristTaxQuerySchema, response: { 200: TouristTaxResSchema } } },
    controller.collected.bind(controller),
  );

  done();
};
