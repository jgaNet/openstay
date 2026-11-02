import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { PaymentController } from '@Contexts/Payments/Presentation/API/REST/Controllers/PaymentController';
import { PayBookingResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/payment.routes.schema';

/** The booking's traveller pays it: the provider's payment and its url are answered at once. */
export const paymentRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new PaymentController({ module: paymentsModule });

  fastify.post(
    '/bookings/:id/pay',
    { schema: { tags: ['payments'], response: { 200: PayBookingResSchema } } },
    controller.pay.bind(controller),
  );

  done();
};
