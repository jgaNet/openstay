import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyOrganisationController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyOrganisationController';
import {
  CreateOrganisationBodySchema,
  CreateOrganisationResSchema,
  GetMyOrganisationsResSchema,
  GetOrganisationResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/organisations.routes.schema';

/** Mounted from the root, so that its routes are the full paths the request names (ADR 16). */
export const organisationRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const controller = new FastifyOrganisationController({ module: accountsModule });

  fastify.post(
    '/organisations',
    { schema: { tags: ['organisations'], body: CreateOrganisationBodySchema, response: CreateOrganisationResSchema } },
    controller.create.bind(controller),
  );

  fastify.get(
    '/organisations/mine',
    { schema: { tags: ['organisations'], response: GetMyOrganisationsResSchema } },
    controller.getMine.bind(controller),
  );

  fastify.get(
    '/organisations/:id',
    { schema: { tags: ['organisations'], response: GetOrganisationResSchema } },
    controller.get.bind(controller),
  );

  done();
};
