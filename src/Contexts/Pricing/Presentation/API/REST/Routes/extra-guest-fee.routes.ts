import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ExtraGuestFeeController } from '@Contexts/Pricing/Presentation/API/REST/Controllers/ExtraGuestFeeController';
import { ExtraGuestFeeBodySchema } from '@Contexts/Pricing/Presentation/API/REST/Routes/extra-guest-fee.routes.schema';

export const extraGuestFeeRoutes = function (
  fastify: FastifyInstance,
  { pricingModule }: { pricingModule: Module },
  done: () => void,
) {
  const controller = new ExtraGuestFeeController({ module: pricingModule });

  fastify.put(
    '/listings/:id/extra-guests',
    { schema: { tags: ['pricing'], body: ExtraGuestFeeBodySchema } },
    controller.setExtraGuestFee.bind(controller),
  );

  done();
};
