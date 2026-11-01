import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { OrganisationController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/OrganisationController';
import {
  CreateOrganisationBodySchema,
  OrganisationIdResSchema,
  OrganisationResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/organisation.routes.schema';

export const organisationRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const organisationController = new OrganisationController({ module: accountsModule });

  fastify.post(
    '/organisations',
    {
      schema: {
        tags: ['organisations'],
        body: CreateOrganisationBodySchema,
        response: { 201: OrganisationIdResSchema },
      },
    },
    organisationController.create.bind(organisationController),
  );

  fastify.get(
    '/organisations/mine',
    {
      schema: {
        tags: ['organisations'],
        response: { 200: { type: 'array', items: OrganisationResSchema } },
      },
    },
    organisationController.mine.bind(organisationController),
  );

  fastify.get(
    '/organisations/:id',
    {
      schema: {
        tags: ['organisations'],
        response: { 200: OrganisationResSchema },
      },
    },
    organisationController.get.bind(organisationController),
  );

  fastify.post(
    '/organisations/:id/members',
    {
      schema: {
        tags: ['organisations'],
        body: {
          type: 'object',
          required: ['email', 'role'],
          properties: { email: { type: 'string' }, role: { type: 'string' } },
        },
      },
    },
    organisationController.addMember.bind(organisationController),
  );

  fastify.post(
    '/organisations/:id/members/:accountId/remove',
    {},
    organisationController.removeMember.bind(organisationController),
  );

  done();
};
