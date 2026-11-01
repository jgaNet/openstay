import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyOrganisationController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyOrganisationController';
import {
  AddMemberBodySchema,
  CreateOrganisationBodySchema,
  CreateOrganisationResSchema,
  GetMyOrganisationsResSchema,
  GetOrganisationResSchema,
  MemberChangeResSchema,
  MemberParamsSchema,
  OrganisationParamsSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/organisations.routes.schema';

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
    controller.mine.bind(controller),
  );

  fastify.get(
    '/organisations/:id',
    { schema: { tags: ['organisations'], params: OrganisationParamsSchema, response: GetOrganisationResSchema } },
    controller.get.bind(controller),
  );

  fastify.post(
    '/organisations/:id/members',
    {
      schema: {
        tags: ['organisations'],
        params: OrganisationParamsSchema,
        body: AddMemberBodySchema,
        response: MemberChangeResSchema,
      },
    },
    controller.addMember.bind(controller),
  );

  fastify.post(
    '/organisations/:id/members/:accountId/remove',
    {
      schema: {
        tags: ['organisations'],
        params: MemberParamsSchema,
        response: MemberChangeResSchema,
      },
    },
    controller.removeMember.bind(controller),
  );

  done();
};
