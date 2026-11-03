import { Module } from '@Architecture/Application';
import { FastifyInstance } from 'fastify';

import { FastifyPaymentController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPaymentController';
import {
  BookingRefundsResSchema,
  DeclarePaidResSchema,
  PayBookingResSchema,
  RefundBookingBodySchema,
  RefundBookingResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): the traveller of a booking pays it, at the provider (ADR 32); a host declares it paid
 * directly, outside OpenStay (ADR 40); a host refunds part of it and every party that reads it reads its refunds (ADR 36).
 */
export const paymentRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentController({ module: paymentsModule });

  fastify.post(
    '/bookings/:id/pay',
    { schema: { tags: ['payments'], response: PayBookingResSchema } },
    controller.pay.bind(controller),
  );
  fastify.post(
    '/bookings/:id/declare-paid',
    { schema: { tags: ['payments'], response: DeclarePaidResSchema } },
    controller.declarePaid.bind(controller),
  );
  fastify.post(
    '/bookings/:id/refunds',
    { schema: { tags: ['payments'], body: RefundBookingBodySchema, response: RefundBookingResSchema } },
    controller.refund.bind(controller),
  );
  fastify.get(
    '/bookings/:id/refunds',
    { schema: { tags: ['payments'], response: BookingRefundsResSchema } },
    controller.refunds.bind(controller),
  );

  done();
};
