import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ExperiencePhotoFile } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoFile';
import { FastifyExperiencesController } from '@Contexts/Experiences/Presentation/API/REST/Controllers/FastifyExperiencesController';
import {
  AcceptedResSchema,
  AddExperiencePhotoFromUrlBodySchema,
  AddExperiencePhotoQuerySchema,
  ExperiencePhotoParamsSchema,
  ImportExperiencePhotosBodySchema,
  ReorderExperiencePhotosBodySchema,
  GetExperienceOccurrencesResSchema,
  OccurrenceParamsSchema,
  ScheduleOccurrencesBodySchema,
  SetBestTimesBodySchema,
  SetOpeningHoursBodySchema,
  DescribeExperienceBodySchema,
  DraftExperienceBodySchema,
  ExperienceParamsSchema,
  GetExperienceResSchema,
  GetExperienceChecklistResSchema,
  PriceExperienceBodySchema,
  ReinstateExperienceBodySchema,
  TranslateExperienceBodySchema,
  TranslationParamsSchema,
  GetMyExperiencesResSchema,
  LocateExperienceBodySchema,
  SearchExperiencesQuerySchema,
  SearchExperiencesResSchema,
  SetExperienceAccessBodySchema,
} from '@Contexts/Experiences/Presentation/API/REST/Routes/experiences.routes.schema';

/**
 * Mounted at the root, with the full paths: the experiences, their translations, their price, their life (published, unpublished,
 * archived), their checklist, their photos, their occurrences, their search, the signed-in account's own, and an administrator's
 * reinstatement of one moderation suspended.
 */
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

  fastify.put(
    '/experiences/:id/translations/:lang',
    {
      schema: {
        tags: ['experiences'],
        params: TranslationParamsSchema,
        body: TranslateExperienceBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.translateExperience.bind(experiences),
  );

  fastify.put(
    '/experiences/:id/price',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: PriceExperienceBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.priceExperience.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/publish',
    { schema: { tags: ['experiences'], params: ExperienceParamsSchema, response: AcceptedResSchema } },
    experiences.publishExperience.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/unpublish',
    { schema: { tags: ['experiences'], params: ExperienceParamsSchema, response: AcceptedResSchema } },
    experiences.unpublishExperience.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/archive',
    { schema: { tags: ['experiences'], params: ExperienceParamsSchema, response: AcceptedResSchema } },
    experiences.archiveExperience.bind(experiences),
  );

  fastify.get(
    '/experiences/:id/checklist',
    {
      schema: { tags: ['experiences'], params: ExperienceParamsSchema, response: GetExperienceChecklistResSchema },
    },
    experiences.readExperienceChecklist.bind(experiences),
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

  // The photos of an experience, as a listing's (ADR 108): the bytes themselves, under a parser scoped to this plugin, the body limit the
  // domain's cap, so a larger body is a 413 before anything runs; from an address, or imported from the files an assistant passes, as
  // actions; the order a part replaced wholesale; a removal an action on the photo, named (ADR 53).
  fastify.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, next) => {
    next(null, body);
  });
  fastify.post(
    '/experiences/:id/photos',
    {
      bodyLimit: ExperiencePhotoFile.MAX_BYTES,
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        querystring: AddExperiencePhotoQuerySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.addExperiencePhoto.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/photos/from-url',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: AddExperiencePhotoFromUrlBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.addExperiencePhotoFromUrl.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/photos/import',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: ImportExperiencePhotosBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.importExperiencePhotos.bind(experiences),
  );

  fastify.put(
    '/experiences/:id/photos/order',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: ReorderExperiencePhotosBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.reorderExperiencePhotos.bind(experiences),
  );

  fastify.post(
    '/experiences/:id/photos/:photo/remove',
    { schema: { tags: ['experiences'], params: ExperiencePhotoParamsSchema, response: AcceptedResSchema } },
    experiences.removeExperiencePhoto.bind(experiences),
  );

  fastify.post(
    '/admin/experiences/:id/reinstate',
    {
      schema: {
        tags: ['experiences'],
        params: ExperienceParamsSchema,
        body: ReinstateExperienceBodySchema,
        response: AcceptedResSchema,
      },
    },
    experiences.reinstateExperience.bind(experiences),
  );

  done();
};
