import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, ExecutionContext } from '@Architecture/Application';

import { DraftExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandEvent';
import { DescribeExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandEvent';
import { TranslateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/TranslateExperience/TranslateExperienceCommandEvent';
import { LocateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandEvent';
import { SetExperienceAccessCommandEvent } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandEvent';
import { PriceExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandEvent';
import { SetOpeningHoursCommandEvent } from '@Contexts/Experiences/Application/Commands/SetOpeningHours/SetOpeningHoursCommandEvent';
import { SetBestTimesCommandEvent } from '@Contexts/Experiences/Application/Commands/SetBestTimes/SetBestTimesCommandEvent';
import { PublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandEvent';
import { UnpublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/UnpublishExperience/UnpublishExperienceCommandEvent';
import { ArchiveExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/ArchiveExperience/ArchiveExperienceCommandEvent';
import { ReinstateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/ReinstateExperience/ReinstateExperienceCommandEvent';
import { ScheduleOccurrencesCommandEvent } from '@Contexts/Experiences/Application/Commands/ScheduleOccurrences/ScheduleOccurrencesCommandEvent';
import { CancelOccurrenceCommandEvent } from '@Contexts/Experiences/Application/Commands/CancelOccurrence/CancelOccurrenceCommandEvent';
import { AddExperiencePhotoFromUrlCommandEvent } from '@Contexts/Experiences/Application/Commands/AddExperiencePhotoFromUrl/AddExperiencePhotoFromUrlCommandEvent';
import { ImportExperiencePhotosCommandEvent } from '@Contexts/Experiences/Application/Commands/ImportExperiencePhotos/ImportExperiencePhotosCommandEvent';
import { ReorderExperiencePhotosCommandEvent } from '@Contexts/Experiences/Application/Commands/ReorderExperiencePhotos/ReorderExperiencePhotosCommandEvent';
import { RemoveExperiencePhotoCommandEvent } from '@Contexts/Experiences/Application/Commands/RemoveExperiencePhoto/RemoveExperiencePhotoCommandEvent';
import { GetExperienceQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperience/GetExperienceQueryHandler';
import { GetExperienceOccurrencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperienceOccurrences/GetExperienceOccurrencesQueryHandler';
import { GetExperienceChecklistQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperienceChecklist/GetExperienceChecklistQueryHandler';
import { GetMyExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetMyExperiences/GetMyExperiencesQueryHandler';
import { SearchExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/SearchExperiences/SearchExperiencesQueryHandler';
import {
  AddExperiencePhotoFromUrlBodySchema,
  CancelOccurrenceResultSchema,
  DescribeExperienceBodySchema,
  DraftExperienceBodySchema,
  ExperiencePhotoResultSchema,
  ExperiencePhotosResultSchema,
  GetExperienceChecklistResSchema,
  GetExperienceOccurrencesResSchema,
  GetExperienceResSchema,
  GetMyExperiencesResSchema,
  ImportExperiencePhotosResultSchema,
  LocateExperienceBodySchema,
  PriceExperienceBodySchema,
  ReinstateExperienceBodySchema,
  ReinstateExperienceResultSchema,
  ReorderExperiencePhotosBodySchema,
  ScheduleOccurrencesBodySchema,
  ScheduleOccurrencesResultSchema,
  SearchExperiencesQuerySchema,
  SearchExperiencesResSchema,
  SetBestTimesBodySchema,
  SetExperienceAccessBodySchema,
  SetOpeningHoursBodySchema,
  TranslateExperienceBodySchema,
} from '@Contexts/Experiences/Presentation/API/REST/Routes/experiences.routes.schema';
import { ReportExperienceCommandEvent } from '@Contexts/Moderation/Application/Commands/ReportExperience/ReportExperienceCommandEvent';
import {
  ReportExperienceBodySchema,
  ReportExperienceResSchema,
} from '@Contexts/Moderation/Presentation/API/REST/Routes/reports.routes.schema';

import { OPENAI_FILE } from './listingOperations';
import {
  answer,
  APPROVED_ACTION_INPUT,
  listed,
  Operation,
  outcomeOf,
  str,
  withId,
  withLanguage,
  type Answers,
  type JsonSchema,
} from './table';

/**
 * The organiser's journey over an experience and the traveller's search for one (the experience-catalog storm, ADR 99, ADR 101): the
 * commands of Experiences an organiser sends about one of their experiences, each the REST route's body with the experience's id
 * beside it, answering the experience as the organiser reads it afterwards, as a listing's do; its occurrences and its photos, each
 * answering what the command answers; the reads of an experience, its checklist, its occurrences, the organiser's own and the search;
 * a report of one, Moderation's, and an administrator's reinstatement. Publishing, archiving and reinstating run on an approval, as
 * a listing's do. The levels, the scopes and the approvals are the fragments' (`exposure/`).
 */
type Input = Record<string, unknown>;
type Build = (input: Input) => CommandEvent<unknown>;

const body = (schema: unknown): JsonSchema => schema as JsonSchema;

const readExperience = (application: Application, context: ExecutionContext, experienceId: string, language: unknown) =>
  application
    .getModule('Experiences')
    .getQuery(GetExperienceQueryHandler)
    .handle({ experienceId, acceptLanguage: str(language) ?? null }, context);

/** Publishes the command and waits for it; on success answers the experience as the caller reads it, in the language asked. */
async function thenRead(
  build: Build,
  input: Input,
  context: ExecutionContext,
  application: Application,
  experienceId: (result: unknown) => string = () => String(input.experienceId),
): Promise<IResult<unknown>> {
  const done = await outcomeOf(build(input), context);
  if (done.isFailure()) return done;
  return readExperience(application, context, experienceId(done.data), input.language);
}

/** The body as sent, with the experience's id, as the controller spreads it into the command. */
const bodyWith =
  (Event: { set(payload: never): CommandEvent<unknown> }) =>
  (input: Input): CommandEvent<unknown> => {
    const rest = { ...input };
    delete rest.language;
    return Event.set(rest as never);
  };

const EXPERIENCE_ANSWER = answer(GetExperienceResSchema as unknown as Answers);

/** A command on one experience, its id in the input, answering the experience as the organiser reads it afterwards. */
function onExperience(name: string, schema: JsonSchema, build: Build): Operation {
  return {
    name,
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: withLanguage(withId('experienceId', schema)),
    output: EXPERIENCE_ANSWER,
    command: build,
    async run(input, context, application) {
      return thenRead(build, input, context, application);
    },
  };
}

/** A command on one experience that runs on the person's approval (ADR 100), answering the experience afterwards. */
function approvedOnExperience(name: string, what: string, build: Build): Operation {
  return {
    name,
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withLanguage(APPROVED_ACTION_INPUT('experienceId', `The experience of this ${what}`, what)),
    output: EXPERIENCE_ANSWER,
    command: build,
    async run(input, context, application) {
      const done = await outcomeOf(build(input), context);
      if (done.isFailure()) return done;
      return this.answer!(input, done.data, context, application);
    },
    async answer(input, _result, context, application) {
      return readExperience(application, context, String(input.experienceId), input.language);
    },
  };
}

/** A text of the search's query string, from a text or a number (an assistant sends numbers); none when it is not given. */
const queryText = (value: unknown): string | undefined =>
  typeof value === 'number' || typeof value === 'boolean' ? String(value) : str(value);

const NUMERIC = ['lat', 'lng', 'radiusKm', 'maxPrice', 'limit'];

/**
 * search_experiences' input: the route's query string, each value text there and read by the domain; the numbers and `free` may come
 * as numbers and a boolean, as an assistant sends them, and are passed on as the text the route would carry.
 */
const SEARCH_INPUT: JsonSchema = withLanguage({
  ...(SearchExperiencesQuerySchema as unknown as JsonSchema),
  properties: Object.fromEntries(
    Object.entries(
      (SearchExperiencesQuerySchema as unknown as { properties: Record<string, JsonSchema> }).properties,
    ).map(([name, schema]) => [
      name,
      NUMERIC.includes(name)
        ? { ...schema, type: ['number', 'string'] }
        : name === 'free'
          ? { ...schema, type: ['boolean', 'string'] }
          : schema,
    ]),
  ),
});

/**
 * upload_experience_photos' input: the experience, and the files the organiser sent in the conversation, which a client that passes
 * files gives as file references (`openai/fileParams`, ADR 130), as a listing's are.
 */
const UPLOAD_PHOTOS_INPUT: JsonSchema = {
  type: 'object',
  $defs: { OpenAIFile: OPENAI_FILE },
  properties: {
    experienceId: { type: 'string' },
    photos: { type: 'array', minItems: 1, maxItems: 20, items: { $ref: '#/$defs/OpenAIFile' } },
  },
  required: ['experienceId', 'photos'],
  additionalProperties: false,
};

/** The provider's name the files of upload_experience_photos are kept under, with their ids: the photos' source. */
const OPENAI_FILES = 'openai';

/** The file references, as the command takes any provider's files: the provider, the id, the address, the name if given. */
function importedFilesOf(input: Input) {
  const files = Array.isArray(input.photos) ? (input.photos as Record<string, unknown>[]) : [];
  return files.map(file => ({
    provider: OPENAI_FILES,
    fileId: str(file.file_id) ?? '',
    url: str(file.download_url) ?? '',
    ...(str(file.file_name) ? { name: str(file.file_name) } : {}),
  }));
}

export const experienceOperations: Operation[] = [
  // The reads: anyone's search and an experience's page; the organiser side's own, its checklist; its occurrences.
  {
    name: 'SearchExperiences',
    kind: 'query',
    context: 'Experiences',
    anonymous: true,
    idempotent: true,
    input: SEARCH_INPUT,
    output: answer(SearchExperiencesResSchema as unknown as Answers),
    async run(input, context, application) {
      const text = (name: string) => queryText(input[name]);
      return application
        .getModule('Experiences')
        .getQuery(SearchExperiencesQueryHandler)
        .handle(
          {
            lat: text('lat'),
            lng: text('lng'),
            radiusKm: text('radiusKm'),
            category: text('category'),
            from: text('from'),
            to: text('to'),
            free: text('free'),
            maxPrice: text('maxPrice'),
            currency: text('currency'),
            cursor: text('cursor'),
            limit: text('limit'),
            acceptLanguage: str(input.language) ?? null,
          },
          context,
        );
    },
  },
  {
    name: 'GetExperience',
    kind: 'query',
    context: 'Experiences',
    anonymous: true,
    idempotent: true,
    input: withLanguage({
      type: 'object',
      required: ['experienceId'],
      properties: { experienceId: { type: 'string' } },
    }),
    output: EXPERIENCE_ANSWER,
    async run(input, context, application) {
      return readExperience(application, context, String(input.experienceId), input.language);
    },
  },
  {
    name: 'GetExperienceOccurrences',
    kind: 'query',
    context: 'Experiences',
    anonymous: true,
    idempotent: true,
    input: { type: 'object', required: ['experienceId'], properties: { experienceId: { type: 'string' } } },
    output: answer(GetExperienceOccurrencesResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Experiences')
        .getQuery(GetExperienceOccurrencesQueryHandler)
        .handle({ experienceId: String(input.experienceId) }, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetMyExperiences',
    kind: 'query',
    context: 'Experiences',
    anonymous: false,
    idempotent: true,
    input: withLanguage({ type: 'object', properties: {} }),
    output: answer(GetMyExperiencesResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Experiences')
        .getQuery(GetMyExperiencesQueryHandler)
        .handle({ acceptLanguage: str(input.language) ?? null }, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetExperienceChecklist',
    kind: 'query',
    context: 'Experiences',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['experienceId'], properties: { experienceId: { type: 'string' } } },
    output: answer(GetExperienceChecklistResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Experiences')
        .getQuery(GetExperienceChecklistQueryHandler)
        .handle({ experienceId: String(input.experienceId) }, context);
    },
  },
  // The organiser's commands, each answering the experience as they read it afterwards.
  {
    name: 'DraftExperience',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: withLanguage({ ...body(DraftExperienceBodySchema), type: 'object' }),
    output: EXPERIENCE_ANSWER,
    command: input =>
      DraftExperienceCommandEvent.set(
        str(input.organisationId) === undefined ? {} : { organisationId: str(input.organisationId)! },
      ),
    async run(input, context, application) {
      return thenRead(this.command!, input, context, application, result => (result as { id: string }).id);
    },
  },
  onExperience('DescribeExperience', body(DescribeExperienceBodySchema), bodyWith(DescribeExperienceCommandEvent)),
  {
    // The translation's language is the route's second parameter; the answer is read in it.
    name: 'TranslateExperience',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: withId('experienceId', body(TranslateExperienceBodySchema), {
      translationLanguage: { type: 'string', description: 'The language of the translation, a BCP 47 tag' },
    }),
    output: EXPERIENCE_ANSWER,
    command: input =>
      TranslateExperienceCommandEvent.set({
        experienceId: String(input.experienceId),
        language: String(input.translationLanguage),
        title: String(input.title),
        description: String(input.description),
      }),
    async run(input, context, application) {
      return thenRead(this.command!, { ...input, language: input.translationLanguage }, context, application);
    },
  },
  onExperience('LocateExperience', body(LocateExperienceBodySchema), bodyWith(LocateExperienceCommandEvent)),
  onExperience('SetExperienceAccess', body(SetExperienceAccessBodySchema), input =>
    SetExperienceAccessCommandEvent.set({
      experienceId: String(input.experienceId),
      mode: input.mode as string,
      bookingUrl: (input.bookingUrl as string | null | undefined) ?? null,
    }),
  ),
  onExperience('PriceExperience', body(PriceExperienceBodySchema), input =>
    PriceExperienceCommandEvent.set({
      experienceId: String(input.experienceId),
      free: input.free as boolean,
      perAdult: (input.perAdult as number | null | undefined) ?? null,
      perChild: (input.perChild as number | null | undefined) ?? null,
      currency: (input.currency as string | null | undefined) ?? null,
    }),
  ),
  onExperience('SetOpeningHours', body(SetOpeningHoursBodySchema), input =>
    SetOpeningHoursCommandEvent.set({
      experienceId: String(input.experienceId),
      week: input.week as never,
      closedDates: (input.closedDates as string[] | undefined) ?? [],
    }),
  ),
  onExperience('SetBestTimes', body(SetBestTimesBodySchema), input =>
    SetBestTimesCommandEvent.set({ experienceId: String(input.experienceId), times: input.times as never }),
  ),
  onExperience('UnpublishExperience', { type: 'object', properties: {} }, input =>
    UnpublishExperienceCommandEvent.set({ experienceId: String(input.experienceId) }),
  ),
  approvedOnExperience('PublishExperience', 'publication', input =>
    PublishExperienceCommandEvent.set({
      experienceId: String(input.experienceId),
      approvalId: str(input.approvalId),
    }),
  ),
  approvedOnExperience('ArchiveExperience', 'archiving', input =>
    ArchiveExperienceCommandEvent.set({
      experienceId: String(input.experienceId),
      approvalId: str(input.approvalId),
    }),
  ),
  // Its occurrences: scheduled, answering their ids; one cancelled, answering its id.
  {
    name: 'ScheduleOccurrences',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: withId('experienceId', body(ScheduleOccurrencesBodySchema)),
    output: ScheduleOccurrencesResultSchema as unknown as JsonSchema,
    command: input =>
      ScheduleOccurrencesCommandEvent.set({
        experienceId: String(input.experienceId),
        start: String(input.start),
        end: String(input.end),
        capacity: (input.capacity as number | null | undefined) ?? null,
        repeatWeeklyUntil: (input.repeatWeeklyUntil as string | null | undefined) ?? null,
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'CancelOccurrence',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: { type: 'object', required: ['occurrenceId'], properties: { occurrenceId: { type: 'string' } } },
    output: CancelOccurrenceResultSchema as unknown as JsonSchema,
    command: input => CancelOccurrenceCommandEvent.set({ occurrenceId: String(input.occurrenceId) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  // Its photos, as a listing's (feature listing-photos): each answering what the command answers.
  {
    name: 'AddExperiencePhotoFromUrl',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: withId('experienceId', body(AddExperiencePhotoFromUrlBodySchema)),
    output: ExperiencePhotoResultSchema as unknown as JsonSchema,
    command: input =>
      AddExperiencePhotoFromUrlCommandEvent.set({ experienceId: String(input.experienceId), url: String(input.url) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  // The files the organiser sent, imported at once; each file is answered on its own. Idempotent: a file already imported adds nothing.
  {
    name: 'ImportExperiencePhotos',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: true,
    input: UPLOAD_PHOTOS_INPUT,
    output: ImportExperiencePhotosResultSchema as unknown as JsonSchema,
    command: input =>
      ImportExperiencePhotosCommandEvent.set({
        experienceId: String(input.experienceId),
        photos: importedFilesOf(input),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'ReorderExperiencePhotos',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: withId('experienceId', body(ReorderExperiencePhotosBodySchema)),
    output: ExperiencePhotosResultSchema as unknown as JsonSchema,
    command: input =>
      ReorderExperiencePhotosCommandEvent.set({
        experienceId: String(input.experienceId),
        photoIds: input.photoIds as string[],
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'RemoveExperiencePhoto',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    input: {
      type: 'object',
      required: ['experienceId', 'photoId'],
      properties: { experienceId: { type: 'string' }, photoId: { type: 'string' } },
    },
    output: ExperiencePhotosResultSchema as unknown as JsonSchema,
    command: input =>
      RemoveExperiencePhotoCommandEvent.set({
        experienceId: String(input.experienceId),
        photoId: String(input.photoId),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  // A report of an experience, Moderation's, answering the report's id; an administrator's reinstatement, on an approval.
  {
    name: 'ReportExperience',
    kind: 'command',
    context: 'Moderation',
    anonymous: false,
    idempotent: false,
    input: withId('experienceId', body(ReportExperienceBodySchema)),
    output: (ReportExperienceResSchema as unknown as { 201: JsonSchema })[201],
    command: input =>
      ReportExperienceCommandEvent.set({
        experienceId: String(input.experienceId),
        reason: String(input.reason),
        ...(str(input.details) === undefined ? {} : { details: str(input.details) }),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'ReinstateExperience',
    kind: 'command',
    context: 'Experiences',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('experienceId', body(ReinstateExperienceBodySchema), {
      approvalId: {
        type: 'string',
        description:
          'The administrator’s approval of this reinstatement (ADR 100), from request_approval once they granted it',
      },
    }),
    output: ReinstateExperienceResultSchema as unknown as JsonSchema,
    command: input =>
      ReinstateExperienceCommandEvent.set({
        experienceId: String(input.experienceId),
        note: String(input.note),
        approvalId: str(input.approvalId),
      }),
    async run(input, context, application) {
      const done = await outcomeOf(this.command!(input), context);
      if (done.isFailure()) return done;
      return this.answer!(input, done.data, context, application);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
];
