import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyFlagsController } from '@Contexts/Moderation/Presentation/API/REST/Controllers/FastifyFlagsController';
import { ListFlagsResSchema } from '@Contexts/Moderation/Presentation/API/REST/Routes/flags.routes.schema';

/** Mounted at the root, with the full path: the administrators read the flags of suspicious accounts (feature 68, ADR 71). */
export const flagRoutes = function (
  fastify: FastifyInstance,
  { moderationModule }: { moderationModule: Module },
  done: () => void,
) {
  const flags = new FastifyFlagsController({ module: moderationModule });

  fastify.get(
    '/admin/flags',
    { schema: { tags: ['moderation'], response: ListFlagsResSchema } },
    flags.listFlags.bind(flags),
  );

  done();
};
