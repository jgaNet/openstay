import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyTouristTaxController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyTouristTaxController';
import {
  GetTouristTaxQuerySchema,
  GetTouristTaxResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/tourist-tax.routes.schema';

/** Mounted at the root, with the full path (ADR 16, ADR 30): a host reads the tourist tax they collected for their cities (ADR 42). */
export const touristTaxRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const touristTax = new FastifyTouristTaxController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/tourist-tax',
    {
      schema: {
        tags: ['payments'],
        querystring: GetTouristTaxQuerySchema,
        response: GetTouristTaxResSchema,
      },
    },
    touristTax.readTouristTax.bind(touristTax),
  );

  done();
};
