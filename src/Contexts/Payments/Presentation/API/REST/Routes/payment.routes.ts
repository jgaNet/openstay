import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { PaymentController } from '@Contexts/Payments/Presentation/API/REST/Controllers/PaymentController';
import {
  BookingRefundsResSchema,
  PayBookingResSchema,
  RefundBookingBodySchema,
  RefundIdResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payment.routes.schema';

/** The booking's traveller pays it: the provider's payment and its url are answered at once. Its refunds are made and read here too. */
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

  fastify.post('/bookings/:id/declare-paid', {}, controller.declarePaid.bind(controller));

  fastify.post(
    '/bookings/:id/refunds',
    {
      schema: {
        tags: ['payments'],
        body: RefundBookingBodySchema,
        response: { 201: RefundIdResSchema },
      },
    },
    controller.refund.bind(controller),
  );

  fastify.get(
    '/bookings/:id/refunds',
    { schema: { tags: ['payments'], response: { 200: BookingRefundsResSchema } } },
    controller.refunds.bind(controller),
  );

  done();
};
