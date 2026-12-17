import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { AddExperiencePhotoCommandEvent } from '@Contexts/Experiences/Application/Commands/AddExperiencePhoto/AddExperiencePhotoCommandEvent';
import { AddExperiencePhotoFromUrlCommandEvent } from '@Contexts/Experiences/Application/Commands/AddExperiencePhotoFromUrl/AddExperiencePhotoFromUrlCommandEvent';
import {
  ExperiencePhotoImportFile,
  ImportExperiencePhotosCommandEvent,
} from '@Contexts/Experiences/Application/Commands/ImportExperiencePhotos/ImportExperiencePhotosCommandEvent';
import { RemoveExperiencePhotoCommandEvent } from '@Contexts/Experiences/Application/Commands/RemoveExperiencePhoto/RemoveExperiencePhotoCommandEvent';
import { ReorderExperiencePhotosCommandEvent } from '@Contexts/Experiences/Application/Commands/ReorderExperiencePhotos/ReorderExperiencePhotosCommandEvent';
import { CancelOccurrenceCommandEvent } from '@Contexts/Experiences/Application/Commands/CancelOccurrence/CancelOccurrenceCommandEvent';
import { DescribeExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandEvent';
import { DraftExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandEvent';
import { LocateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandEvent';
import { PublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandEvent';
import { ScheduleOccurrencesCommandEvent } from '@Contexts/Experiences/Application/Commands/ScheduleOccurrences/ScheduleOccurrencesCommandEvent';
import { SetBestTimesCommandEvent } from '@Contexts/Experiences/Application/Commands/SetBestTimes/SetBestTimesCommandEvent';
import { SetExperienceAccessCommandEvent } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandEvent';
import { SetOpeningHoursCommandEvent } from '@Contexts/Experiences/Application/Commands/SetOpeningHours/SetOpeningHoursCommandEvent';
import { ArchiveExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/ArchiveExperience/ArchiveExperienceCommandEvent';
import { ReinstateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/ReinstateExperience/ReinstateExperienceCommandEvent';
import { PriceExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandEvent';
import { TranslateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/TranslateExperience/TranslateExperienceCommandEvent';
import { UnpublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/UnpublishExperience/UnpublishExperienceCommandEvent';
import { GetExperienceChecklistQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperienceChecklist/GetExperienceChecklistQueryHandler';
import { GetExperienceOccurrencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperienceOccurrences/GetExperienceOccurrencesQueryHandler';
import { GetExperienceQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperience/GetExperienceQueryHandler';
import { GetMyExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetMyExperiences/GetMyExperiencesQueryHandler';
import {
  SearchExperiencesQuery,
  SearchExperiencesQueryHandler,
} from '@Contexts/Experiences/Application/Queries/SearchExperiences/SearchExperiencesQueryHandler';

/** The experiences over HTTP (the experience-catalog storm): each command answered 202 with its operation, each query read at once. */
export class FastifyExperiencesController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Drafts an experience: the operation's result is `{ id }`. */
  async draftExperience(req: FastifyRequest<{ Body: { organisationId?: string } | undefined }>, reply: FastifyReply) {
    const organisationId = req.body?.organisationId;
    return reply.acceptCommand(DraftExperienceCommandEvent.set(organisationId === undefined ? {} : { organisationId }));
  }

  /** Describes an experience: the operation's result is `{ id }`. */
  async describeExperience(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { defaultLanguage: string; title: string; description: string; categories: string[] };
    }>,
    reply: FastifyReply,
  ) {
    const { defaultLanguage, title, description, categories } = req.body;
    return reply.acceptCommand(
      DescribeExperienceCommandEvent.set({
        experienceId: req.params.id,
        defaultLanguage,
        title,
        description,
        categories,
      }),
    );
  }

  /** Places an experience on the map: the operation's result is `{ id }`. */
  async locateExperience(
    req: FastifyRequest<{
      Params: { id: string };
      Body: {
        latitude: number;
        longitude: number;
        address: string;
        city: string;
        country: string;
        timeZone: string;
      };
    }>,
    reply: FastifyReply,
  ) {
    const { latitude, longitude, address, city, country, timeZone } = req.body;
    return reply.acceptCommand(
      LocateExperienceCommandEvent.set({
        experienceId: req.params.id,
        latitude,
        longitude,
        address,
        city,
        country,
        timeZone,
      }),
    );
  }

  /** Sets how a person attends an experience: the operation's result is `{ id }`. */
  async setExperienceAccess(
    req: FastifyRequest<{ Params: { id: string }; Body: { mode: string; bookingUrl?: string | null } }>,
    reply: FastifyReply,
  ) {
    const { mode, bookingUrl } = req.body;
    return reply.acceptCommand(
      SetExperienceAccessCommandEvent.set({ experienceId: req.params.id, mode, bookingUrl: bookingUrl ?? null }),
    );
  }

  /** Writes an experience's title and description in a language other than its default one: the operation's result is `{ id }`. */
  async translateExperience(
    req: FastifyRequest<{ Params: { id: string; lang: string }; Body: { title: string; description: string } }>,
    reply: FastifyReply,
  ) {
    const { title, description } = req.body;
    return reply.acceptCommand(
      TranslateExperienceCommandEvent.set({
        experienceId: req.params.id,
        language: req.params.lang,
        title,
        description,
      }),
    );
  }

  /** Sets an experience's indicative price: the operation's result is `{ id }`. */
  async priceExperience(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { free: boolean; perAdult?: number | null; perChild?: number | null; currency?: string | null };
    }>,
    reply: FastifyReply,
  ) {
    const { free, perAdult, perChild, currency } = req.body;
    return reply.acceptCommand(
      PriceExperienceCommandEvent.set({
        experienceId: req.params.id,
        free,
        perAdult: perAdult ?? null,
        perChild: perChild ?? null,
        currency: currency ?? null,
      }),
    );
  }

  /** Publishes an experience, or publishes it again: the operation's result is `{ id }`. */
  async publishExperience(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(PublishExperienceCommandEvent.set({ experienceId: req.params.id }));
  }

  /** Unpublishes a published experience: the operation's result is `{ id }`. */
  async unpublishExperience(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(UnpublishExperienceCommandEvent.set({ experienceId: req.params.id }));
  }

  /**
   * Reinstates an experience moderation suspended, as an administrator, with the note saying why: the operation's result is
   * `{ id, status }`, its status as its organiser left it.
   */
  async reinstateExperience(
    req: FastifyRequest<{ Params: { id: string }; Body: { note: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ReinstateExperienceCommandEvent.set({ experienceId: req.params.id, note: req.body.note }),
    );
  }

  /** Archives an experience, for good: the operation's result is `{ id }`. */
  async archiveExperience(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ArchiveExperienceCommandEvent.set({ experienceId: req.params.id }));
  }

  /** Sets, replaces or clears when an experience is open: the operation's result is `{ id }`. */
  async setOpeningHours(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { week: Record<string, { from: string; to: string }[]>; closedDates?: string[] };
    }>,
    reply: FastifyReply,
  ) {
    const { week, closedDates } = req.body;
    return reply.acceptCommand(
      SetOpeningHoursCommandEvent.set({ experienceId: req.params.id, week, closedDates: closedDates ?? [] }),
    );
  }

  /** Sets, replaces or clears the best times to visit an experience: the operation's result is `{ id }`. */
  async setBestTimes(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { times: { months?: number[] | null; from: string; to: string; crowd: string }[] };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SetBestTimesCommandEvent.set({ experienceId: req.params.id, times: req.body.times }));
  }

  /** Schedules occurrences of an experience: the operation's result is `{ ids }`, the first to start first. */
  async scheduleOccurrences(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { start: string; end: string; capacity?: number | null; repeatWeeklyUntil?: string | null };
    }>,
    reply: FastifyReply,
  ) {
    const { start, end, capacity, repeatWeeklyUntil } = req.body;
    return reply.acceptCommand(
      ScheduleOccurrencesCommandEvent.set({
        experienceId: req.params.id,
        start,
        end,
        capacity: capacity ?? null,
        repeatWeeklyUntil: repeatWeeklyUntil ?? null,
      }),
    );
  }

  /** Cancels an occurrence: the operation's result is `{ id }`. */
  async cancelOccurrence(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(CancelOccurrenceCommandEvent.set({ occurrenceId: req.params.id }));
  }

  /** Adds a photo from the bytes of the body: the operation's result is the photo as it is read. */
  async addExperiencePhoto(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { name: string }; Body: Buffer | undefined }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      AddExperiencePhotoCommandEvent.set({
        experienceId: req.params.id,
        name: req.query.name,
        bytes: new Uint8Array(req.body ?? []),
      }),
    );
  }

  /** Adds a photo from a public https address: the operation's result is the photo as it is read. */
  async addExperiencePhotoFromUrl(
    req: FastifyRequest<{ Params: { id: string }; Body: { url: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      AddExperiencePhotoFromUrlCommandEvent.set({ experienceId: req.params.id, url: req.body.url }),
    );
  }

  /** Imports the files an assistant passes: the operation's result answers each file on its own, with the photos in order. */
  async importExperiencePhotos(
    req: FastifyRequest<{ Params: { id: string }; Body: { photos: ExperiencePhotoImportFile[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ImportExperiencePhotosCommandEvent.set({ experienceId: req.params.id, photos: req.body.photos }),
    );
  }

  /** Puts the photos in a new order, the first the cover: the operation's result is `{ photos }`, in their new order. */
  async reorderExperiencePhotos(
    req: FastifyRequest<{ Params: { id: string }; Body: { photoIds: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ReorderExperiencePhotosCommandEvent.set({ experienceId: req.params.id, photoIds: req.body.photoIds }),
    );
  }

  /** Removes a photo: the operation's result is `{ photos }`, the photos left. */
  async removeExperiencePhoto(req: FastifyRequest<{ Params: { id: string; photo: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      RemoveExperiencePhotoCommandEvent.set({ experienceId: req.params.id, photoId: req.params.photo }),
    );
  }

  /** The occurrences of an experience, for whoever reads the experience. */
  async readExperienceOccurrences(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetExperienceOccurrencesQueryHandler)
      .handle({ experienceId: req.params.id }, req.executionContext);
    return answer(result, reply);
  }

  /** One experience, in the reader's language: anyone reads a published one, its organiser side any other. */
  async readExperience(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetExperienceQueryHandler)
      .handle(
        { experienceId: req.params.id, acceptLanguage: req.headers['accept-language'] ?? null },
        req.executionContext,
      );
    return answer(result, reply);
  }

  /** The checklist of an experience, for its organiser side. */
  async readExperienceChecklist(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ error: 'NotAllowed', message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetExperienceChecklistQueryHandler)
      .handle({ experienceId: req.params.id }, req.executionContext);
    return answer(result, reply);
  }

  /** A page of the published experiences around a point, for anyone, each card in the reader's language. */
  async searchExperiences(req: FastifyRequest<{ Querystring: SearchExperiencesQuery }>, reply: FastifyReply) {
    const { lat, lng, radiusKm, category, from, to, free, maxPrice, currency, cursor, limit } = req.query;
    const result = await this.#module.getQuery(SearchExperiencesQueryHandler).handle(
      {
        lat,
        lng,
        radiusKm,
        category,
        from,
        to,
        free,
        maxPrice,
        currency,
        cursor,
        limit,
        acceptLanguage: req.headers['accept-language'] ?? null,
      },
      req.executionContext,
    );
    return answer(result, reply);
  }

  /** The experiences of the signed-in account's organiser side, in the reader's language. */
  async readMyExperiences(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ error: 'NotAllowed', message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetMyExperiencesQueryHandler)
      .handle({ acceptLanguage: req.headers['accept-language'] ?? null }, req.executionContext);
    return answer(result, reply);
  }
}

/** A query's answer: its read model, or its refusal named by its rule, with the status the rule's kind has. */
function answer(result: IResult<unknown>, reply: FastifyReply) {
  if (result.isSuccess()) return result.data;
  const { type, message } = result.error;
  const status = type === 'NotFound' ? 404 : type === 'NotAllowed' ? 401 : 400;
  return reply.code(status).send({ error: type, message });
}
