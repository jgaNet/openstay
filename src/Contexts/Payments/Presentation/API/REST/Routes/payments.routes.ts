import { FastifyInstance } from 'fastify';

import { FastifyPaymentController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPaymentController';
import { PayBookingResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes.schema';

/** Mounted at the root, with full paths (ADR 16): the traveller of a booking pays it, at the provider (ADR 32). */
export const paymentRoutes = function (fastify: FastifyInstance, _options: object, done: () => void) {
  const controller = new FastifyPaymentController();

  fastify.post(
    '/bookings/:id/pay',
    { schema: { tags: ['payments'], response: PayBookingResSchema } },
    controller.pay.bind(controller),
  );

  done();
};
