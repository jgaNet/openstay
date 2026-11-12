import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyTraderController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyTraderController';
import {
  ClearTraderResSchema,
  DeclareTraderBodySchema,
  DeclareTraderResSchema,
  GetTraderResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/trader.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): a host declares, clears and reads its own trader information, so it is a
 * professional host or a private one (request 78, ADR 80).
 */
export const traderRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const controller = new FastifyTraderController({ module: accountsModule });

  fastify.put(
    '/hosts/me/trader',
    { schema: { tags: ['accounts'], body: DeclareTraderBodySchema, response: DeclareTraderResSchema } },
    controller.declare.bind(controller),
  );
  fastify.post(
    '/hosts/me/trader/clear',
    { schema: { tags: ['accounts'], response: ClearTraderResSchema } },
    controller.clear.bind(controller),
  );
  fastify.get(
    '/hosts/me/trader',
    { schema: { tags: ['accounts'], response: GetTraderResSchema } },
    controller.read.bind(controller),
  );

  done();
};
