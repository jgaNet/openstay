import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyHostPageController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyHostPageController';
import { ActionResSchema } from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';
import {
  GetHostPageResSchema,
  GetMyHostPagesResSchema,
  OpenHostPageBodySchema,
  PickHostPageListingsBodySchema,
  RenameHostPageBodySchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/host-pages.routes.schema';

/**
 * A host's page, the direct channel (the direct-channel storm). `/host-pages/mine` is the caller's own pages, which no page can be
 * named (`mine` is no name), and is declared before the read by name, which it would otherwise answer.
 */
export const hostPageRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyHostPageController({ module: listingsModule });

  fastify.post(
    '/host-pages',
    { schema: { tags: ['host-pages'], body: OpenHostPageBodySchema, response: ActionResSchema } },
    controller.openPage.bind(controller),
  );

  fastify.put(
    '/host-pages/:id/name',
    { schema: { tags: ['host-pages'], body: RenameHostPageBodySchema, response: ActionResSchema } },
    controller.renamePage.bind(controller),
  );

  fastify.put(
    '/host-pages/:id/listings',
    { schema: { tags: ['host-pages'], body: PickHostPageListingsBodySchema, response: ActionResSchema } },
    controller.pickPageListings.bind(controller),
  );

  fastify.get(
    '/host-pages/mine',
    { schema: { tags: ['host-pages'], response: GetMyHostPagesResSchema } },
    controller.readMyPages.bind(controller),
  );

  fastify.get(
    '/host-pages/:name',
    { schema: { tags: ['host-pages'], response: GetHostPageResSchema } },
    controller.readPage.bind(controller),
  );

  done();
};
