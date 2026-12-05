import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyAccountLinkController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyAccountLinkController';
import {
  GetMyLinksResSchema,
  LinkParamsSchema,
  LinkSubjectBodySchema,
  LinkSubjectResSchema,
  UnlinkSubjectResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/account-links.routes.schema';

/** Mounted from the root, with full paths, as the account routes are (ADR 16). */
export const accountLinkRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const controller = new FastifyAccountLinkController({ module: accountsModule });

  fastify.post(
    '/accounts/links',
    { schema: { tags: ['accounts'], body: LinkSubjectBodySchema, response: LinkSubjectResSchema } },
    controller.link.bind(controller),
  );

  fastify.get(
    '/accounts/me/links',
    { schema: { tags: ['accounts'], response: GetMyLinksResSchema } },
    controller.getMyLinks.bind(controller),
  );

  fastify.delete(
    '/accounts/me/links/:id',
    { schema: { tags: ['accounts'], params: LinkParamsSchema, response: UnlinkSubjectResSchema } },
    controller.unlink.bind(controller),
  );

  done();
};
