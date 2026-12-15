import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { DescribePassportCommandEvent } from '@Contexts/Accounts/Application/Commands/DescribePassport/DescribePassportCommandEvent';
import { OpenPassportPhotoUploadLinkCommandEvent } from '@Contexts/Accounts/Application/Commands/OpenPassportPhotoUploadLink/OpenPassportPhotoUploadLinkCommandEvent';
import { RemovePassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/RemovePassportPhoto/RemovePassportPhotoCommandEvent';
import { ReportPassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/ReportPassportPhoto/ReportPassportPhotoCommandEvent';
import { SetPassportPhotoFromUrlCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportPhotoFromUrl/SetPassportPhotoFromUrlCommandEvent';
import { SetPassportVisibilityCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportVisibility/SetPassportVisibilityCommandEvent';
import { SetTravelPreferencesCommandEvent } from '@Contexts/Accounts/Application/Commands/SetTravelPreferences/SetTravelPreferencesCommandEvent';
import { GetMyPassportQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyPassport/GetMyPassportQueryHandler';
import { GetPassportPhotoQueryHandler } from '@Contexts/Accounts/Application/Queries/GetPassportPhoto/GetPassportPhotoQueryHandler';
import { GetTravellerPassportQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTravellerPassport/GetTravellerPassportQueryHandler';
import { withPassportUploadPage } from '@Contexts/Accounts/Application/PassportPhotoExceptions';
import {
  DescribePassportBodySchema,
  GetMyPassportResSchema,
  GetTravellerPassportResSchema,
  OpenPassportPhotoUploadLinkResultSchema,
  ReportPassportPhotoBodySchema,
  SetPassportVisibilityBodySchema,
  SetTravelPreferencesBodySchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/passport.routes.schema';

import { OPENAI_FILE } from './listingOperations';
import { outcomeOf, PendingOperation, withId, type JsonSchema, type Operation } from './table';

/**
 * The traveller's passport (ADR 145) on the MCP channel: the traveller reads it, as data or as a card where the client renders
 * views, describes it, chooses what a host sees and sets their travel preferences; a host reads the passport of a traveller who
 * asked them, and may report its photo. A view never sees a token, so the photo is answered inline, as a data URL of its bytes
 * (a JPEG of at most 480 pixels a side), to whom the passport shows it; its address stays the API's.
 */
type Input = Record<string, unknown>;
const NOTHING: JsonSchema = { type: 'object', properties: {} };

const PHOTO: JsonSchema = {
  type: 'object',
  required: ['id', 'url'],
  properties: {
    id: { type: 'string' },
    url: { type: 'string', description: 'The API address of its bytes, read with the bearer token' },
    dataUrl: { type: 'string', description: 'The photo itself, inline, for a view to show' },
  },
};

/** The route's answer schema, with the photo as the channel answers it. */
function withInlinePhoto(schemas: unknown, nullable: boolean): JsonSchema {
  const ok = (schemas as { 200: JsonSchema })[200];
  const properties = { ...(ok.properties as Record<string, unknown>) };
  properties.photo = nullable ? { anyOf: [PHOTO, { type: 'null' }] } : PHOTO;
  return { ...ok, properties };
}

async function inlinePhoto<T extends { photo?: { id: string; url: string } | null }>(
  view: T,
  context: ExecutionContext,
  application: Application,
): Promise<T> {
  if (!view.photo) return view;
  const bytes = await application
    .getModule('Accounts')
    .getQuery(GetPassportPhotoQueryHandler)
    .handle({ photoId: view.photo.id }, context);
  if (bytes.isFailure()) return view;
  const dataUrl = `data:${bytes.data.type};base64,${Buffer.from(bytes.data.bytes).toString('base64')}`;
  return { ...view, photo: { ...view.photo, dataUrl } };
}

const readMine = async (context: ExecutionContext, application: Application): Promise<IResult<unknown>> => {
  const result = await application.getModule('Accounts').getQuery(GetMyPassportQueryHandler).handle(undefined, context);
  return result.isFailure() ? result : Result.ok(await inlinePhoto(result.data, context, application));
};

async function publishThen(
  command: CommandEvent<unknown>,
  context: ExecutionContext,
  after: (result: unknown) => Promise<IResult<unknown>>,
): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(command, context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS) return Result.fail(new PendingOperation(operation.id));
  return after(operation.result?.data);
}

const MINE = withInlinePhoto(GetMyPassportResSchema, true);

/**
 * set_passport_photo's input: the photo either as a public https address (`url`) or as one file the person sent in the conversation
 * (`file`), an OpenAI file reference whose temporary address Akoste fetches (ADR 130).
 */
const PHOTO_INPUT: JsonSchema = {
  type: 'object',
  $defs: { OpenAIFile: OPENAI_FILE },
  properties: {
    url: { type: 'string', description: 'The public https address of the image' },
    file: { $ref: '#/$defs/OpenAIFile' },
  },
};

/** The address the photo is fetched from: the file's temporary one when the person sent a file, the url given otherwise. */
function photoAddressOf(input: Input): string {
  const file = input.file as { download_url?: unknown } | undefined;
  if (file && typeof file.download_url === 'string') return file.download_url;
  return typeof input.url === 'string' ? input.url : '';
}

/** A change of the traveller's own passport, answered with the passport as it now stands. */
const change = (name: string, input: JsonSchema, build: (input: Input) => CommandEvent<unknown>): Operation => ({
  name,
  kind: 'command',
  context: 'Accounts',
  anonymous: false,
  idempotent: true,
  input,
  output: MINE,
  command: build,
  async run(input, context, application) {
    return publishThen(build(input), context, () => readMine(context, application));
  },
});

export const passportOperations: Operation[] = [
  {
    name: 'GetMyPassport',
    kind: 'query',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    input: NOTHING,
    output: MINE,
    run: (_input, context, application) => readMine(context, application),
  },
  {
    name: 'GetTravellerPassport',
    kind: 'query',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
    output: withInlinePhoto(GetTravellerPassportResSchema, false),
    async run(input, context, application) {
      const result = await application
        .getModule('Accounts')
        .getQuery(GetTravellerPassportQueryHandler)
        .handle({ accountId: String(input.accountId) }, context);
      return result.isFailure() ? result : Result.ok(await inlinePhoto(result.data, context, application));
    },
  },
  change('DescribePassport', DescribePassportBodySchema as unknown as JsonSchema, input =>
    DescribePassportCommandEvent.set({
      firstName: String(input.firstName),
      lastName: String(input.lastName),
      presentation: String(input.presentation),
      languages: (input.languages as unknown[]).map(String),
      city: String(input.city),
    }),
  ),
  change('SetPassportVisibility', SetPassportVisibilityBodySchema as unknown as JsonSchema, input =>
    SetPassportVisibilityCommandEvent.set({ shown: input.shown as Record<string, boolean> }),
  ),
  {
    name: 'SetPassportPhotoFromUrl',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    input: PHOTO_INPUT,
    output: MINE,
    command: input => SetPassportPhotoFromUrlCommandEvent.set({ url: photoAddressOf(input) }),
    // An address Akoste may not fetch or cannot read is answered with an upload link, opened then: the traveller sets the photo
    // from their device, without signing in. Should the link be refused too, the refusal stays as it was.
    async run(input, context, application) {
      const set = await outcomeOf(this.command!(input), context);
      if (set.isSuccess()) return readMine(context, application);
      const type = (set.error as { type?: string }).type;
      if (type !== 'PassportPhotoUrlNotAllowed' && type !== 'PassportPhotoUnreachable') return set;
      const link = await outcomeOf(OpenPassportPhotoUploadLinkCommandEvent.set({}), context);
      return link.isSuccess()
        ? Result.fail(withPassportUploadPage(set.error, (link.data as { url: string }).url))
        : set;
    },
  },
  {
    name: 'OpenPassportPhotoUploadLink',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: false,
    input: NOTHING,
    output: OpenPassportPhotoUploadLinkResultSchema as unknown as JsonSchema,
    command: () => OpenPassportPhotoUploadLinkCommandEvent.set({}),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  change('RemovePassportPhoto', NOTHING, () => RemovePassportPhotoCommandEvent.set({})),
  change('SetTravelPreferences', SetTravelPreferencesBodySchema as unknown as JsonSchema, input =>
    SetTravelPreferencesCommandEvent.set({
      adults: input.adults as number,
      children: input.children as number,
      pet: Boolean(input.pet),
      settings: (input.settings as unknown[]).map(String),
      currency: input.currency === null ? null : String(input.currency),
    }),
  ),
  {
    name: 'ReportPassportPhoto',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: false,
    input: withId('accountId', ReportPassportPhotoBodySchema as unknown as JsonSchema),
    output: {
      type: 'object',
      required: ['reportId'],
      properties: { reportId: { type: 'string', description: 'The report Moderation opens' } },
    },
    command: input =>
      ReportPassportPhotoCommandEvent.set({ accountId: String(input.accountId), reason: String(input.reason) }),
    async run(input, context) {
      return publishThen(this.command!(input), context, async result =>
        Result.ok({ reportId: (result as { id: string }).id }),
      );
    },
  },
];
