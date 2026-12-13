import { Module } from '@Architecture/Application';
import { FastifyInstance } from 'fastify';

import { TransferProofFile } from '@Contexts/Payments/Domain/Payment/TransferProofFile';
import { FastifyPaymentController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPaymentController';
import {
  BookingRefundsResSchema,
  ConfirmTransferResSchema,
  ContestTransferBodySchema,
  ContestTransferResSchema,
  DeclarePaidResSchema,
  PayBookingResSchema,
  RefundBookingBodySchema,
  RefundBookingResSchema,
  RefundPreviewQuerySchema,
  RefundPreviewResSchema,
  GetBookingPaymentResSchema,
  SendTransferProofQuerySchema,
  SendTransferProofResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): the traveller of a booking pays it, at the provider (ADR 32); a host declares it paid
 * directly, outside Port Ouvert (ADR 40); the traveller sends a proof of a direct transfer, which the host side confirms or contests
 * (feature 73); a host refunds part of it and every party that reads it reads its refunds (ADR 36).
 */
export const paymentRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentController({ module: paymentsModule });

  fastify.post(
    '/bookings/:id/pay',
    // No body schema: the body is optional (the web sends none), and the controller checks its shape (ADR 100, ADR 112).
    { schema: { tags: ['payments'], response: PayBookingResSchema } },
    controller.pay.bind(controller),
  );
  fastify.post(
    '/bookings/:id/declare-paid',
    // No body schema: the body is optional (the web sends none), and the controller checks its shape (ADR 100).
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
  fastify.get(
    '/bookings/:id/payment',
    { schema: { tags: ['payments'], response: GetBookingPaymentResSchema } },
    controller.payment.bind(controller),
  );
  fastify.get(
    '/bookings/:id/refunds/preview',
    { schema: { tags: ['payments'], querystring: RefundPreviewQuerySchema, response: RefundPreviewResSchema } },
    controller.refundPreview.bind(controller),
  );

  // A proof's body is the file itself. The parser is scoped to this plugin, as the uploads' is; the file is kept as bytes, and its
  // size is limited to the largest file the domain accepts, so a larger body is answered 413 before it is read.
  fastify.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, next) => {
    next(null, body);
  });
  fastify.post(
    '/bookings/:id/transfer-proof',
    {
      bodyLimit: TransferProofFile.MAX_BYTES,
      schema: { tags: ['payments'], querystring: SendTransferProofQuerySchema, response: SendTransferProofResSchema },
    },
    controller.sendTransferProof.bind(controller),
  );
  // A proof's bytes, not JSON: no response schema, and its refusals are the same JSON as the other reads.
  fastify.get('/bookings/:id/transfer-proof', controller.transferProof.bind(controller));
  fastify.post(
    '/bookings/:id/transfer/confirm',
    // No body schema: the body is optional (the web sends none), and the controller checks its shape (ADR 100).
    { schema: { tags: ['payments'], response: ConfirmTransferResSchema } },
    controller.confirmTransfer.bind(controller),
  );
  fastify.post(
    '/bookings/:id/transfer/contest',
    { schema: { tags: ['payments'], body: ContestTransferBodySchema, response: ContestTransferResSchema } },
    controller.contestTransfer.bind(controller),
  );

  done();
};
