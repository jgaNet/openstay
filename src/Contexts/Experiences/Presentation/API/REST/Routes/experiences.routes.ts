import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyExperiencesController } from '@Contexts/Experiences/Presentation/API/REST/Controllers/FastifyExperiencesController';
import {
  AcceptedResSchema,
  DescribeExperienceBodySchema,
  DraftExperienceBodySchema,
  ExperienceParamsSchema,
  GetExperienceResSchema,
  GetMyExperiencesResSchema,
  LocateExperienceBodySchema,
  SearchExperiencesQuerySchema,
  SearchExperiencesResSchema,
  SetExperienceAccessBodySchema,
} from '@Contexts/Experiences/Presentation/API/REST/Routes/experiences.routes.schema';

/** Mounted at the root, with the full paths: the experiences, their search, and the signed-in account's own. */
export const experienceRoutes = function (
  fastify: FastifyInstance,
  { experiencesModule }: { experiencesModule: Module },
  done: () => void,
) {
  const experiences = new FastifyExperiencesController({ module: experiencesModule });

  fastify.post(
    '/experiences',
    { schema: { tags: ['experiences'], body: DraftExperienceBodySchema, response: AcceptedResSchema } },
    experiences.draftExperience.bind(experiences),
  );

  fastify.get(
    '/experiences',
    {
      schema: {
        tags: ['experiences'],
        querystring: SearchExperiencesQuerySchema,
        response: SearchExperiencesResSchema,
      },
    },
    experiences.searchExperiences.bind(experiences),
  );

  fastify.get(
    '/my/experiences',
    { schema: { tags: ['experiences'], response: GetMyExperiencesResSchema } },
    experiences.readMyExperiences.bind(experiences),
  );

  fastify.get(
    '/experiences/:id',
    { schema: { tags: ['experiences'], params: ExperienceParamsSchema, response: GetExperienceResSchema } },
    experiences.readExperience.bind(experiences),
  );

  fastify.put(
    '/experiences/:id',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: DescribeExperienceBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.describeExperience.bind(experiences),
  );

  fastify.put(
    '/experiences/:id/location',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: LocateExperienceBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.locateExperience.bind(experiences),
  );

  fastify.put(
    '/experiences/:id/access',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: SetExperienceAccessBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.setExperienceAccess.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/publish',
    { schema: { tags: ['experiences'], params: ExperienceParamsSchema, response: AcceptedResSchema } },
    experiences.publishExperience.bind(experiences),
  );

  done();
};
