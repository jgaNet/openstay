import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyRegulationsController } from '@Contexts/Regulations/Presentation/API/REST/Controllers/FastifyRegulationsController';
import {
  GetCityNightCapResSchema,
  GetCityRegistrationResSchema,
  GetCityTouristTaxesResSchema,
  SetCityNightCapBodySchema,
  SetCityNightCapResSchema,
  SetCityRegistrationBodySchema,
  SetCityRegistrationResSchema,
  SetCityTouristTaxBodySchema,
  SetCityTouristTaxResSchema,
} from '@Contexts/Regulations/Presentation/API/REST/Routes/regulations.routes.schema';

/** Mounted at the root, with the full paths: a city's registration rule, set by an administrator and read by anyone (feature 79). */
export const regulationsRoutes = function (
  fastify: FastifyInstance,
  { regulationsModule }: { regulationsModule: Module },
  done: () => void,
) {
  const controller = new FastifyRegulationsController({ module: regulationsModule });

  fastify.put(
    '/admin/cities/:city/registration',
    {
      schema: {
        tags: ['regulations'],
        body: SetCityRegistrationBodySchema,
        response: SetCityRegistrationResSchema,
      },
    },
    controller.set.bind(controller),
  );

  fastify.put(
    '/admin/cities/:city/tourist-tax',
    {
      schema: {
        tags: ['regulations'],
        body: SetCityTouristTaxBodySchema,
        response: SetCityTouristTaxResSchema,
      },
    },
    controller.setTouristTax.bind(controller),
  );

  fastify.get(
    '/admin/cities/:city/tourist-tax',
    { schema: { tags: ['regulations'], response: GetCityTouristTaxesResSchema } },
    controller.getTouristTaxes.bind(controller),
  );

  fastify.put(
    '/admin/cities/:city/night-cap',
    {
      schema: {
        tags: ['regulations'],
        body: SetCityNightCapBodySchema,
        response: SetCityNightCapResSchema,
      },
    },
    controller.setNightCap.bind(controller),
  );

  fastify.get(
    '/admin/cities/:city/night-cap',
    { schema: { tags: ['regulations'], response: GetCityNightCapResSchema } },
    controller.getNightCap.bind(controller),
  );

  fastify.get(
    '/cities/:city/registration',
    { schema: { tags: ['regulations'], response: GetCityRegistrationResSchema } },
    controller.get.bind(controller),
  );

  done();
};
