import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyReceiptsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyReceiptsController';
import { GetMyReceiptsResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/receipts.routes.schema';

/** Mounted at the root, with full paths (ADR 16): a signed-in account lists its own receipts, the most recent first (feature 46). */
export const receiptRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const receipts = new FastifyReceiptsController({ module: paymentsModule });

  fastify.get(
    '/receipts/mine',
    { schema: { tags: ['payments'], response: GetMyReceiptsResSchema } },
    receipts.listReceipts.bind(receipts),
  );

  done();
};
