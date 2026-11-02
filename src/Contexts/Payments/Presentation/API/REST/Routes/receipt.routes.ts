import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ReceiptController } from '@Contexts/Payments/Presentation/API/REST/Controllers/ReceiptController';
import { ReceiptsResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/receipt.routes.schema';

/** The receipts of the signed-in account's own money movements, the most recent first. */
export const receiptRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new ReceiptController({ module: paymentsModule });

  fastify.get(
    '/receipts/mine',
    { schema: { tags: ['payments'], response: { 200: ReceiptsResSchema } } },
    controller.listMine.bind(controller),
  );

  done();
};
