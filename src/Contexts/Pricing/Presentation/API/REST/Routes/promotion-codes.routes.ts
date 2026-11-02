import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { PromotionCodeController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/PromotionCodeController';
import {
  PromotionCodeBodySchema,
  PromotionCodeIdResSchema,
  PromotionCodesResSchema,
} from '@Contexts/Pricing/Presentation/API/REST/Routes/promotion-codes.routes.schema';

export const promotionCodeRoutes = function (
  fastify: FastifyInstance,
  { pricingModule }: { pricingModule: Module },
  done: () => void,
) {
  const controller = new PromotionCodeController({ module: pricingModule });

  fastify.post(
    '/listings/:id/codes',
    {
      schema: {
        tags: ['pricing'],
        body: PromotionCodeBodySchema,
        response: { 201: PromotionCodeIdResSchema },
      },
    },
    controller.createPromotionCode.bind(controller),
  );

  fastify.get(
    '/listings/:id/codes',
    { schema: { tags: ['pricing'], response: { 200: PromotionCodesResSchema } } },
    controller.getPromotionCodes.bind(controller),
  );

  done();
};
