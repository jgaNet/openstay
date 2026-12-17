import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { OpenPhotoUploadLinkCommandEvent } from '@Contexts/Listings/Application/Commands/OpenPhotoUploadLink/OpenPhotoUploadLinkCommandEvent';
import { withUploadPage } from '@Contexts/Listings/Application/PhotoExceptions';
import { ImportListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/ImportListingPhotos/ImportListingPhotosCommandEvent';
import { AddListingPhotoFromUrlCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhotoFromUrl/AddListingPhotoFromUrlCommandEvent';
import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { ProposeSettingCommandEvent } from '@Contexts/Listings/Application/Commands/ProposeSetting/ProposeSettingCommandEvent';
import { DeclareSettingsCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareSettings/DeclareSettingsCommandEvent';
import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';
import { DeclareTouristTaxCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandEvent';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { SetFreeHostingCommandEvent } from '@Contexts/Listings/Application/Commands/SetFreeHosting/SetFreeHostingCommandEvent';
import { SetEventVenueCommandEvent } from '@Contexts/Listings/Application/Commands/SetEventVenue/SetEventVenueCommandEvent';
import { GetEventTypesQueryHandler } from '@Contexts/Listings/Application/Queries/GetEventTypes/GetEventTypesQueryHandler';
import { SetListingVisibilityCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingVisibility/SetListingVisibilityCommandEvent';
import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';
import { SetListingTimeZoneCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingTimeZone/SetListingTimeZoneCommandEvent';
import { SetArrivalInstructionsCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalInstructions/SetArrivalInstructionsCommandEvent';
import { SetLocalTipsCommandEvent } from '@Contexts/Listings/Application/Commands/SetLocalTips/SetLocalTipsCommandEvent';
import { SetListingCountryCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCountry/SetListingCountryCommandEvent';
import { SetListingCurrencyCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCurrency/SetListingCurrencyCommandEvent';
import { SetListingDefaultLanguageCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingDefaultLanguage/SetListingDefaultLanguageCommandEvent';
import { SetRegistrationNumberCommandEvent } from '@Contexts/Listings/Application/Commands/SetRegistrationNumber/SetRegistrationNumberCommandEvent';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { RemoveListingPhotoCommandEvent } from '@Contexts/Listings/Application/Commands/RemoveListingPhoto/RemoveListingPhotoCommandEvent';
import { ReorderListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/ReorderListingPhotos/ReorderListingPhotosCommandEvent';
import { TranslateListingCommandEvent } from '@Contexts/Listings/Application/Commands/TranslateListing/TranslateListingCommandEvent';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetListingHistoryQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingHistory/GetListingHistoryQueryHandler';
import { GetListingTranslationsQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingTranslations/GetListingTranslationsQueryHandler';
import { GetListingSettingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingSettings/GetListingSettingsQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';
import { GetListingChecklistQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingChecklist/GetListingChecklistQueryHandler';
import {
  AddListingPhotoResultSchema,
  ImportListingPhotosResSchema,
  OpenPhotoUploadLinkResultSchema,
  DeclareAmenitiesBodySchema,
  DeclareSettingsBodySchema,
  ProposeSettingBodySchema,
  GetListingSettingsResSchema,
  DeclareHouseRulesBodySchema,
  DeclareTouristTaxBodySchema,
  DescribeListingBodySchema,
  DraftListingBodySchema,
  GetListingChecklistResSchema,
  GetListingResSchema,
  GetListingTranslationsResSchema,
  GetListingHistoryResSchema,
  GetMyListingsResSchema,
  ListingPhotosResultSchema,
  LocateListingBodySchema,
  MoveListingToOrganisationBodySchema,
  ReorderListingPhotosBodySchema,
  SetArrivalDaysBodySchema,
  SetBookingModeBodySchema,
  SetFreeHostingBodySchema,
  SetEventVenueBodySchema,
  GetEventTypesResSchema,
  SetListingVisibilityBodySchema,
  SetBookingWindowBodySchema,
  SetListingCountryBodySchema,
  SetListingTimeZoneBodySchema,
  SetArrivalInstructionsBodySchema,
  SetLocalTipsBodySchema,
  SetListingCurrencyBodySchema,
  SetListingDefaultLanguageBodySchema,
  SetRegistrationNumberBodySchema,
  SetStayLimitsBodySchema,
  TranslateListingBodySchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';
import { ClearSeasonalPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandEvent';
import { CreatePromotionCodeCommandEvent } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandEvent';
import { SetDiscountsCommandEvent } from '@Contexts/Pricing/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';
import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';
import { SetNightlyPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandEvent';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Pricing/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Pricing/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { GetNightlyPricesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetNightlyPrices/GetNightlyPricesQueryHandler';
import { GetPromotionCodesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetPromotionCodes/GetPromotionCodesQueryHandler';
import {
  ClearSeasonalPricesBodySchema,
  CreatePromotionCodeBodySchema,
  GetNightlyPricesQuerySchema,
  GetNightlyPricesResSchema,
  GetPromotionCodesResSchema,
  SetDiscountsBodySchema,
  SetExtraGuestFeeBodySchema,
  SetLastMinuteDiscountBodySchema,
  SetNightlyPricesBodySchema,
  SetSeasonalPriceBodySchema,
  SetSeasonalPricesBodySchema,
} from '@Contexts/Pricing/Presentation/API/REST/Routes/pricing.routes.schema';

import {
  answer,
  APPROVED_ACTION_INPUT,
  Operation,
  outcomeOf,
  PendingOperation,
  str,
  underPath,
  withId,
  withLanguage,
  type Answers,
  type JsonSchema,
} from './table';

/**
 * The host's journey over a listing (ADR 99, ADR 101): the commands of Listings and Pricing a host sends about one of their
 * listings, each answering the listing as the host reads it afterwards, as the REST route's body with the listing's id beside it;
 * and the reads a host makes. The levels, the scopes and the approvals are the fragments' (`exposure/`); the two engaging ones
 * (publishing, archiving) are elsewhere and here, on an approval.
 */
type Input = Record<string, unknown>;
type Build = (input: Input) => CommandEvent<unknown>;

/** Publishes the command and waits for it; on success answers what `after` reads, as the caller. */
async function publishThen(
  build: Build,
  input: Input,
  context: ExecutionContext,
  after: (result: unknown) => Promise<IResult<unknown>>,
): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(build(input), context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS) return Result.fail(new PendingOperation(operation.id));
  return after(operation.result?.data);
}

const readListing = (application: Application, context: ExecutionContext, listingId: string, language: unknown) =>
  application
    .getModule('Listings')
    .getQuery(GetListingQueryHandler)
    .handle({ listingId, acceptLanguage: str(language) ?? null }, context);

/** A command on one listing, its id in the input, answering the listing as the host reads it afterwards. */
/**
 * A file the host sent or chose in ChatGPT, as OpenAI's file references are declared (`openai/fileParams`, ADR 130): a stable
 * `file_id` and a temporary `download_url`, both required, and optionally the type it says and the file's name, never trusted.
 * The four properties, those two required and no other: OpenAI's scan refuses a tool whose file schema says otherwise.
 */
export const OPENAI_FILE: JsonSchema = {
  type: 'object',
  properties: {
    download_url: { type: 'string' },
    file_id: { type: 'string' },
    mime_type: { type: 'string' },
    file_name: { type: 'string' },
  },
  required: ['download_url', 'file_id'],
  additionalProperties: false,
};

/**
 * add_listing_photo's input (ADR 130): the listing, and the photo either as a public https address (`url`) or as one file the host
 * sent in the conversation (`file`), an OpenAI file reference.
 */
const PHOTO_INPUT: JsonSchema = {
  type: 'object',
  $defs: { OpenAIFile: OPENAI_FILE },
  required: ['listingId'],
  properties: {
    listingId: { type: 'string' },
    url: { type: 'string', description: 'The public https address of the image' },
    file: { $ref: '#/$defs/OpenAIFile' },
  },
};

/** The address the photo is fetched from: the file's temporary one when the host sent a file, the url given otherwise. */
function photoAddressOf(input: Record<string, unknown>): string {
  const file = input.file as { download_url?: unknown } | undefined;
  if (file && typeof file.download_url === 'string') return file.download_url;
  return typeof input.url === 'string' ? input.url : '';
}

/**
 * upload_listing_photos' input (feature import-listing-photos): the listing, and the files the host sent or chose in ChatGPT, which it
 * gives as OpenAI's file references (`openai/fileParams`): a stable `file_id`, a temporary `download_url`, and optionally the type it
 * says and the file's name (OPENAI_FILE), one array at the top level of the input, as OpenAI's documentation declares it.
 */
const UPLOAD_PHOTOS_INPUT: JsonSchema = {
  type: 'object',
  $defs: { OpenAIFile: OPENAI_FILE },
  properties: {
    listingId: { type: 'string' },
    photos: { type: 'array', minItems: 1, maxItems: 20, items: { $ref: '#/$defs/OpenAIFile' } },
  },
  required: ['listingId', 'photos'],
  additionalProperties: false,
};

/** The provider's name the files of upload_listing_photos are kept under, with their ids: the photos' source. */
const OPENAI_FILES = 'openai';

/** OpenAI's file references, as the command takes any provider's files: the provider, the id, the address, the name if given. */
function importedFilesOf(input: Record<string, unknown>) {
  const files = Array.isArray(input.photos) ? (input.photos as Record<string, unknown>[]) : [];
  return files.map(file => ({
    provider: OPENAI_FILES,
    fileId: str(file.file_id) ?? '',
    url: str(file.download_url) ?? '',
    ...(str(file.file_name) ? { name: str(file.file_name) } : {}),
  }));
}

function onListing(
  name: string,
  context: 'Listings' | 'Pricing',
  body: JsonSchema,
  build: Build,
  options: { approvable?: boolean } = {},
): Operation {
  return {
    name,
    kind: 'command',
    context,
    anonymous: false,
    idempotent: false,
    ...(options.approvable ? { approvable: true } : {}),
    input: withLanguage(withId('listingId', body)),
    output: answer(GetListingResSchema as unknown as Answers),
    command: build,
    async run(input, executionContext, application) {
      return publishThen(build, input, executionContext, () =>
        readListing(application, executionContext, String(input.listingId), input.language),
      );
    },
  };
}

/** The body as sent, with the listing's id, as the controller spreads it into the command. */
const bodyWith =
  (Event: { set(payload: never): CommandEvent<unknown> }) =>
  (input: Input): CommandEvent<unknown> => {
    const rest = { ...input };
    delete rest.language;
    return Event.set(rest as never);
  };

export const listingOperations: Operation[] = [
  {
    name: 'DraftListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: withLanguage(DraftListingBodySchema as unknown as JsonSchema),
    output: answer(GetListingResSchema as unknown as Answers),
    command: bodyWith(DraftListingCommandEvent),
    async run(input, context, application) {
      return publishThen(bodyWith(DraftListingCommandEvent), input, context, result =>
        readListing(application, context, (result as { id: string }).id, input.language),
      );
    },
  },
  onListing(
    'DescribeListing',
    'Listings',
    DescribeListingBodySchema as unknown as JsonSchema,
    bodyWith(DescribeListingCommandEvent),
  ),
  onListing(
    'LocateListing',
    'Listings',
    LocateListingBodySchema as unknown as JsonSchema,
    bodyWith(LocateListingCommandEvent),
  ),
  onListing(
    'SetListingCountry',
    'Listings',
    SetListingCountryBodySchema as unknown as JsonSchema,
    bodyWith(SetListingCountryCommandEvent),
  ),
  onListing(
    'SetListingTimeZone',
    'Listings',
    SetListingTimeZoneBodySchema as unknown as JsonSchema,
    bodyWith(SetListingTimeZoneCommandEvent),
  ),
  onListing(
    'SetArrivalInstructions',
    'Listings',
    SetArrivalInstructionsBodySchema as unknown as JsonSchema,
    bodyWith(SetArrivalInstructionsCommandEvent),
  ),
  onListing(
    'SetLocalTips',
    'Listings',
    SetLocalTipsBodySchema as unknown as JsonSchema,
    bodyWith(SetLocalTipsCommandEvent),
  ),
  onListing(
    'SetListingCurrency',
    'Listings',
    SetListingCurrencyBodySchema as unknown as JsonSchema,
    bodyWith(SetListingCurrencyCommandEvent),
  ),
  {
    // The body's own `language` is the new default: it is not the language the answer is read in, which is that one.
    name: 'SetListingDefaultLanguage',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', SetListingDefaultLanguageBodySchema as unknown as JsonSchema),
    output: answer(GetListingResSchema as unknown as Answers),
    command: input =>
      SetListingDefaultLanguageCommandEvent.set({
        listingId: String(input.listingId),
        language: String(input.language),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readListing(application, context, String(input.listingId), input.language),
      );
    },
  },
  {
    // The translation's language is the route's second parameter; the answer is read in it.
    name: 'TranslateListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', TranslateListingBodySchema as unknown as JsonSchema, {
      translationLanguage: { type: 'string', description: 'The language of the translation, a BCP 47 tag' },
    }),
    output: answer(GetListingResSchema as unknown as Answers),
    command: input =>
      TranslateListingCommandEvent.set({
        listingId: String(input.listingId),
        language: String(input.translationLanguage),
        title: String(input.title),
        description: String(input.description),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readListing(application, context, String(input.listingId), input.translationLanguage),
      );
    },
  },
  onListing(
    'SetStayLimits',
    'Listings',
    SetStayLimitsBodySchema as unknown as JsonSchema,
    bodyWith(SetStayLimitsCommandEvent),
  ),
  onListing(
    'SetRegistrationNumber',
    'Listings',
    SetRegistrationNumberBodySchema as unknown as JsonSchema,
    bodyWith(SetRegistrationNumberCommandEvent),
  ),
  onListing(
    'SetBookingWindow',
    'Listings',
    SetBookingWindowBodySchema as unknown as JsonSchema,
    bodyWith(SetBookingWindowCommandEvent),
  ),
  onListing(
    'SetArrivalDays',
    'Listings',
    SetArrivalDaysBodySchema as unknown as JsonSchema,
    bodyWith(SetArrivalDaysCommandEvent),
  ),
  onListing(
    'DeclareAmenities',
    'Listings',
    DeclareAmenitiesBodySchema as unknown as JsonSchema,
    bodyWith(DeclareAmenitiesCommandEvent),
  ),
  onListing(
    'DeclareSettings',
    'Listings',
    DeclareSettingsBodySchema as unknown as JsonSchema,
    bodyWith(DeclareSettingsCommandEvent),
  ),
  onListing(
    'ProposeSetting',
    'Listings',
    ProposeSettingBodySchema as unknown as JsonSchema,
    bodyWith(ProposeSettingCommandEvent),
  ),
  onListing(
    'DeclareHouseRules',
    'Listings',
    DeclareHouseRulesBodySchema as unknown as JsonSchema,
    bodyWith(DeclareHouseRulesCommandEvent),
  ),
  onListing(
    'SetBookingMode',
    'Listings',
    SetBookingModeBodySchema as unknown as JsonSchema,
    bodyWith(SetBookingModeCommandEvent),
  ),
  onListing(
    'SetFreeHosting',
    'Listings',
    SetFreeHostingBodySchema as unknown as JsonSchema,
    bodyWith(SetFreeHostingCommandEvent),
  ),
  // A listing let as an event venue, by the day, on request, with a deposit (the event-venues storm).
  onListing(
    'SetEventVenue',
    'Listings',
    SetEventVenueBodySchema as unknown as JsonSchema,
    bodyWith(SetEventVenueCommandEvent),
  ),
  onListing(
    'SetListingVisibility',
    'Listings',
    SetListingVisibilityBodySchema as unknown as JsonSchema,
    bodyWith(SetListingVisibilityCommandEvent),
  ),
  onListing(
    'DeclareTouristTax',
    'Listings',
    DeclareTouristTaxBodySchema as unknown as JsonSchema,
    bodyWith(DeclareTouristTaxCommandEvent),
  ),
  onListing(
    'MoveListingToOrganisation',
    'Listings',
    MoveListingToOrganisationBodySchema as unknown as JsonSchema,
    bodyWith(MoveListingToOrganisationCommandEvent),
  ),
  onListing('SuspendListing', 'Listings', { type: 'object', properties: {} }, input =>
    SuspendListingCommandEvent.set({ listingId: String(input.listingId) }),
  ),
  {
    name: 'ArchiveListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withLanguage(APPROVED_ACTION_INPUT('listingId', 'The listing to archive', 'archiving')),
    output: answer(GetListingResSchema as unknown as Answers),
    command: input =>
      ArchiveListingCommandEvent.set({ listingId: String(input.listingId), approvalId: str(input.approvalId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(input, _result, context, application) {
      return readListing(application, context, String(input.listingId), input.language);
    },
  },
  {
    name: 'GetMyListings',
    kind: 'query',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(GetMyListingsResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application
        .getModule('Listings')
        .getQuery(GetMyListingsQueryHandler)
        .handle(undefined, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    // The assistant's guide through a listing's journey: read-only, asked after every change, before any listing exists too.
    name: 'GetListingChecklist',
    kind: 'query',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: {
      type: 'object',
      properties: {
        listingId: { type: 'string', description: 'The listing; left out, the journey before it is drafted' },
        language: {
          type: 'string',
          description: 'The language the questions are wanted in (an Accept-Language value)',
        },
        skip: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Steps the host chose to leave for later (their keys): next passes over them unless publishing needs them',
        },
      },
    },
    output: answer(GetListingChecklistResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Listings')
        .getQuery(GetListingChecklistQueryHandler)
        .handle(
          {
            listingId: str(input.listingId) ?? null,
            acceptLanguage: str(input.language) ?? null,
            skip: Array.isArray(input.skip) ? input.skip.filter(step => typeof step === 'string') : [],
          },
          context,
        );
    },
  },
  {
    name: 'GetEventTypes',
    kind: 'query',
    context: 'Listings',
    anonymous: true,
    idempotent: true,
    input: withLanguage({ type: 'object', properties: {} }),
    output: answer(GetEventTypesResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Listings')
        .getQuery(GetEventTypesQueryHandler)
        .handle({ acceptLanguage: str(input.language) ?? null }, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetListingSettings',
    kind: 'query',
    context: 'Listings',
    anonymous: true,
    idempotent: true,
    input: withLanguage({ type: 'object', properties: {} }),
    output: answer(GetListingSettingsResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Listings')
        .getQuery(GetListingSettingsQueryHandler)
        .handle({ acceptLanguage: str(input.language) ?? null }, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetListingTranslations',
    kind: 'query',
    context: 'Listings',
    anonymous: true,
    idempotent: true,
    input: { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    output: answer(GetListingTranslationsResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Listings')
        .getQuery(GetListingTranslationsQueryHandler)
        .handle({ listingId: String(input.listingId) }, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  // What happened at a listing, as the caller reads it: its host side, a traveller of it, or an administrator (ADR 167).
  {
    name: 'GetListingHistory',
    kind: 'query',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    output: answer(GetListingHistoryResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Listings')
        .getQuery(GetListingHistoryQueryHandler)
        .handle({ listingId: String(input.listingId) }, context);
    },
  },
  // Pricing: each command answers the listing, whose discounts and extra guest fee Pricing states (ADR 45); the nightly prices
  // of a range are read with get_nightly_prices.
  onListing(
    'SetNightlyPrices',
    'Pricing',
    SetNightlyPricesBodySchema as unknown as JsonSchema,
    bodyWith(SetNightlyPricesCommandEvent),
  ),
  onListing(
    'SetSeasonalPrice',
    'Pricing',
    SetSeasonalPriceBodySchema as unknown as JsonSchema,
    bodyWith(SetSeasonalPriceCommandEvent),
  ),
  onListing(
    'ClearSeasonalPrices',
    'Pricing',
    ClearSeasonalPricesBodySchema as unknown as JsonSchema,
    bodyWith(ClearSeasonalPricesCommandEvent),
  ),
  onListing(
    'SetDiscounts',
    'Pricing',
    SetDiscountsBodySchema as unknown as JsonSchema,
    bodyWith(SetDiscountsCommandEvent),
  ),
  onListing(
    'SetExtraGuestFee',
    'Pricing',
    SetExtraGuestFeeBodySchema as unknown as JsonSchema,
    bodyWith(SetExtraGuestFeeCommandEvent),
  ),
  onListing(
    'SetLastMinuteDiscount',
    'Pricing',
    SetLastMinuteDiscountBodySchema as unknown as JsonSchema,
    bodyWith(SetLastMinuteDiscountCommandEvent),
  ),
  {
    // Several listings at once: nothing to read back as one thing, so the tool answers that it was done.
    name: 'SetSeasonalPriceInListings',
    kind: 'command',
    context: 'Pricing',
    anonymous: false,
    idempotent: false,
    input: SetSeasonalPricesBodySchema as unknown as JsonSchema,
    output: {
      type: 'object',
      required: ['done', 'listingIds'],
      properties: { done: { type: 'boolean' }, listingIds: { type: 'array', items: { type: 'string' } } },
    },
    command: bodyWith(SetSeasonalPriceInListingsCommandEvent),
    async run(input, context) {
      return publishThen(bodyWith(SetSeasonalPriceInListingsCommandEvent), input, context, async () =>
        Result.ok({ done: true, listingIds: input.listingIds }),
      );
    },
  },
  {
    name: 'CreatePromotionCode',
    kind: 'command',
    context: 'Pricing',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', CreatePromotionCodeBodySchema as unknown as JsonSchema),
    output: answer(GetPromotionCodesResSchema as unknown as Answers),
    command: bodyWith(CreatePromotionCodeCommandEvent),
    async run(input, context, application) {
      return publishThen(bodyWith(CreatePromotionCodeCommandEvent), input, context, async () => {
        const codes = await application
          .getModule('Pricing')
          .getQuery(GetPromotionCodesQueryHandler)
          .handle({ listingId: String(input.listingId) }, context);
        return codes.isFailure() ? codes : Result.ok({ items: codes.data });
      });
    },
  },
  {
    name: 'GetPromotionCodes',
    kind: 'query',
    context: 'Pricing',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    output: answer(GetPromotionCodesResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Pricing')
        .getQuery(GetPromotionCodesQueryHandler)
        .handle({ listingId: String(input.listingId) }, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetNightlyPrices',
    kind: 'query',
    context: 'Pricing',
    anonymous: true,
    idempotent: true,
    input: withId('listingId', GetNightlyPricesQuerySchema as unknown as JsonSchema),
    output: answer(GetNightlyPricesResSchema as unknown as Answers),
    async run(input, context, application) {
      const result = await application
        .getModule('Pricing')
        .getQuery(GetNightlyPricesQueryHandler)
        .handle({ listingId: String(input.listingId), from: String(input.from), to: String(input.to) }, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  // The photos of a listing, for the host's assistant (feature listing-photos, ADR 108): each published and waited for, as the quote
  // is, and the result answered as the operation's result, which the route's result schema projects.
  {
    name: 'AddListingPhotoFromUrl',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: PHOTO_INPUT,
    output: AddListingPhotoResultSchema as unknown as JsonSchema,
    command: input =>
      AddListingPhotoFromUrlCommandEvent.set({ listingId: String(input.listingId), url: photoAddressOf(input) }),
    // An address Akoste may not fetch or cannot reach is answered with an upload link for the listing, opened then (ADR 130):
    // the host adds the photo from their device, without signing in. Should the link be refused too, the site's page stays.
    async run(input, context) {
      const added = await outcomeOf(this.command!(input), context);
      const page = added.isFailure()
        ? (added.error as { context?: { uploadPage?: unknown } }).context?.uploadPage
        : undefined;
      if (!added.isFailure() || typeof page !== 'string') return added;
      const link = await outcomeOf(
        OpenPhotoUploadLinkCommandEvent.set({ listingId: String(input.listingId) }),
        context,
      );
      return link.isSuccess() ? Result.fail(withUploadPage(added.error, (link.data as { url: string }).url)) : added;
    },
  },
  // The files a host sent or chose in ChatGPT, imported at once (feature import-listing-photos); the answer is the import's own,
  // each file on its own. Idempotent: a file already imported, by its id or by its bytes, adds nothing.
  {
    name: 'ImportListingPhotos',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: UPLOAD_PHOTOS_INPUT,
    output: ImportListingPhotosResSchema as unknown as JsonSchema,
    command: input =>
      ImportListingPhotosCommandEvent.set({ listingId: String(input.listingId), photos: importedFilesOf(input) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'OpenPhotoUploadLink',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: withId('listingId', { type: 'object', properties: {} }),
    output: OpenPhotoUploadLinkResultSchema as unknown as JsonSchema,
    command: input => OpenPhotoUploadLinkCommandEvent.set({ listingId: String(input.listingId) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'ReorderListingPhotos',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: underPath(['listingId'], ReorderListingPhotosBodySchema as unknown as JsonSchema),
    output: ListingPhotosResultSchema as unknown as JsonSchema,
    command: input =>
      ReorderListingPhotosCommandEvent.set({
        listingId: String(input.listingId),
        photoIds: input.photoIds as string[],
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'RemoveListingPhoto',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    input: {
      type: 'object',
      required: ['listingId', 'photoId'],
      properties: { listingId: { type: 'string' }, photoId: { type: 'string' } },
    },
    output: ListingPhotosResultSchema as unknown as JsonSchema,
    command: input =>
      RemoveListingPhotoCommandEvent.set({ listingId: String(input.listingId), photoId: String(input.photoId) }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
];
