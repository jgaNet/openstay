import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyFeePassThroughController } from '@Contexts/Regulations/Presentation/API/REST/Controllers/FastifyFeePassThroughController';
import {
  GetFeePassThroughResSchema,
  SetFeePassThroughBodySchema,
  SetFeePassThroughResSchema,
} from '@Contexts/Regulations/Presentation/API/REST/Routes/fee-pass-through.routes.schema';

/** Mounted at the root, with the full path: the countries where a card fee is passed on, set and read by an administrator (feature 90). */
export const feePassThroughRoutes = function (
  fastify: FastifyInstance,
  { regulationsModule }: { regulationsModule: Module },
  done: () => void,
) {
  const controller = new FastifyFeePassThroughController({ module: regulationsModule });

  fastify.put(
    '/admin/fee-pass-through',
    { schema: { tags: ['regulations'], body: SetFeePassThroughBodySchema, response: SetFeePassThroughResSchema } },
    controller.setFeePassThrough.bind(controller),
  );

  fastify.get(
    '/admin/fee-pass-through',
    { schema: { tags: ['regulations'], response: GetFeePassThroughResSchema } },
    controller.getFeePassThrough.bind(controller),
  );

  done();
};
