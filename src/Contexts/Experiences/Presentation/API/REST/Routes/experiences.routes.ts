import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyExperiencesController } from '@Contexts/Experiences/Presentation/API/REST/Controllers/FastifyExperiencesController';
import {
  AcceptedResSchema,
  GetExperienceOccurrencesResSchema,
  OccurrenceParamsSchema,
  ScheduleOccurrencesBodySchema,
  SetBestTimesBodySchema,
  SetOpeningHoursBodySchema,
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

/** Mounted at the root, with the full paths: the experiences, their occurrences, their search, and the signed-in account's own. */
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

  fastify.put(
    '/experiences/:id/opening-hours',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: SetOpeningHoursBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.setOpeningHours.bind(experiences),
  );

  fastify.put(
    '/experiences/:id/best-times',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: SetBestTimesBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.setBestTimes.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/occurrences',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: ScheduleOccurrencesBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.scheduleOccurrences.bind(experiences),
  );

  fastify.get(
    '/experiences/:id/occurrences',
    {
      schema: { tags: ['experiences'], params: ExperienceParamsSchema, response: GetExperienceOccurrencesResSchema },
    },
    experiences.readExperienceOccurrences.bind(experiences),
  );

  fastify.post(
    '/occurrences/:id/cancel',
    { schema: { tags: ['experiences'], params: OccurrenceParamsSchema, response: AcceptedResSchema } },
    experiences.cancelOccurrence.bind(experiences),
  );

  done();
};
