import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { LISTING_PHOTO_TYPES, ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { MAX_LISTING_PHOTOS } from '@Contexts/Listings/Domain/Listing/ListingPhoto';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { AMENITIES } from '@SharedKernel/Domain/Amenities';

import { acceptedTerms } from '@Contexts/Listings/Domain/Listing/AcceptedTerms';
import { CityRegistrationRule } from '@Contexts/Listings/Domain/Listing/CityRegistrationRule';
import { CancellationPolicy, ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { digestOfListing } from '@Contexts/Listings/Domain/Listing/ListingDigest';
import { ListingIsArchived } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { SuspendedBy } from '@Contexts/Listings/Domain/Listing/SuspendedBy';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { Rooms } from '@Contexts/Listings/Domain/Listing/Rooms';
import { ICityRegistrations } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { CityTouristTaxRead, ICityTouristTaxes } from '@Contexts/Listings/Application/Ports/ICityTouristTaxes';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IFollowedCalendars } from '@Contexts/Listings/Application/Ports/IFollowedCalendars';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { ITermsAcceptances } from '@Contexts/Listings/Application/Ports/ITermsAcceptances';
import { ListingPages, listingPages } from '@Contexts/Listings/Application/ListingPages';
import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { listedSettings } from '@Contexts/Listings/Application/SettingCatalogues';
import { settingLanguageOf } from '@Contexts/Listings/Application/SettingLabels';

import { ChecklistTexts, textsFor } from './ChecklistTexts';
import { ListingPreviewView, previewOf } from './ListingPreview';

/** The steps of the journey, in the order they are asked. */
export const CHECKLIST_STEPS = [
  'location',
  'layout',
  'amenities',
  'settings',
  'pricing',
  'rules',
  'texts',
  'photos',
  'registration',
  'arrival',
  'visibility',
  'review',
] as const;
export type ChecklistStepKey = (typeof CHECKLIST_STEPS)[number];

/** `done`; `defaulted`: a default is in place and the host has not confirmed it; `missing`; `blocked`: nothing can be done yet. */
export type ChecklistStepState = 'done' | 'defaulted' | 'missing' | 'blocked';

export interface ChecklistStepView {
  key: ChecklistStepKey;
  state: ChecklistStepState;
  /** Whether publishing the listing is refused while the step is not done. */
  required: boolean;
  /** The values recorded, for the summary. */
  current: Record<string, unknown>;
  /** The tool that records the answer. */
  tool: string;
  /**
   * A value Port Ouvert advises, and why, never a publish blocker: the booking mode `request` for a listing that follows outside calendars
   * and takes bookings at once (the calendar-sync-health storm), on the step that holds the booking mode.
   */
  suggested?: { value: unknown; reason: string };
}

export interface ChecklistBlockerView {
  /** The name of the rule publishing would refuse with. */
  code: string;
  message: string;
  /** Who lifts it: the host (outside the conversation), the assistant (with a tool), or the site (a page of Port Ouvert's). */
  resolvedBy: 'host' | 'assistant' | 'site';
}

export interface ChecklistFieldView {
  name: string;
  label: string;
  unit?: 'cents' | 'guests' | 'rooms';
  min?: number;
  max?: number;
}

export interface ChecklistQuestionView {
  step: ChecklistStepKey;
  question: string;
  kind: 'choice' | 'multi_choice' | 'number' | 'text' | 'address' | 'upload' | 'confirm';
  /** For a choice: `value` is what the tool takes, `label` what the host reads. */
  options?: { value: string; label: string }[];
  /** For a question that asks several values at once: each field the tool takes. */
  fields?: ChecklistFieldView[];
  /** A value Port Ouvert proposes, and why: the host confirms it before it is recorded. */
  suggested?: { value: unknown; reason: string };
  /** The page the answer is given on, for a step the assistant cannot record (the photos). */
  url?: string;
  /**
   * For the photos (feature import-listing-photos): the tool that imports the files the host sends, in a client that passes files;
   * the types and the size it takes; how many more the listing takes; and the way left to a client that does not pass files, the
   * upload link's tool and the host's page.
   */
  tool?: string;
  acceptedMimeTypes?: string[];
  maxFileSizeBytes?: number;
  remainingSlots?: number;
  fallbackTool?: string;
  fallbackUrl?: string;
}

/** The journey of a listing towards its publication, as the assistant reads it: what is done, what is missing, what to ask next. */
export interface ListingChecklistView {
  listingId: string | null;
  status: ListingStatus | null;
  /** The listing's digest, which an approval of its publication is bound to (ADR 100); `null` before the listing exists. */
  digest: string | null;
  /** The language the questions are written in. */
  language: string;
  progress: { done: number; total: number };
  steps: ChecklistStepView[];
  publishBlockers: ChecklistBlockerView[];
  /** The question to ask now: the first step not done; `null` once every step is done. */
  next: ChecklistQuestionView | null;
  /** The listing as the host is shown it before they approve its publication; `null` before the listing exists. */
  preview: ListingPreviewView | null;
  links: ListingPages;
}

/** The listing asked about (none: the journey before the draft), the reader's language, and the steps the host declined. */
export interface ChecklistQuery {
  listingId?: string | null;
  acceptLanguage?: string | null;
  /** Steps the host chose to leave for later: `next` passes over them unless publishing needs them. */
  skip?: string[];
}

interface Facts {
  registration: CityRegistrationRule;
  termsAccepted: boolean;
  cityTax: CityTouristTaxRead | null;
  /** Whether the listing follows outside calendars, which Booking answers (the calendar-sync-health storm); none when not told. */
  followsOutsideCalendars?: boolean;
}

/**
 * The checklist of a listing's journey towards its publication (the assistant's guide): every step with its state, what publishing
 * would refuse now and who lifts it, and the next question in the reader's words, so that every assistant asks the same questions in
 * the same order. It decides nothing and changes nothing; what blocks the publication is exactly what `PublishListing` refuses (the
 * terms in force, the town's registration number, a suspension by moderation), read from the same ports. Without a listing, it answers
 * the journey before the draft. A step the host declined (`skip`) is passed over by `next` unless publishing needs it. Only the listing's host and the managers of its organisation read it; to anyone else it does not exist.
 * The questions are in the language asked (`Accept-Language`), else the one the host reads in: French or English.
 */
export class GetListingChecklistQueryHandler extends QueryHandler<
  IListingQueries,
  ChecklistQuery,
  IResult<ListingChecklistView>
> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
    private readonly hosts: IHosts,
    private readonly cityRegistrations: ICityRegistrations,
    private readonly termsAcceptances: ITermsAcceptances,
    private readonly cityTouristTaxes: ICityTouristTaxes,
    private readonly clock: Clock,
    /** The front end's address, the pages the links name are under. */
    private readonly site: string,
    private readonly proposals: ISettingProposalRepository,
    /** Whether a listing follows outside calendars, asked of Booking (the calendar-sync-health storm). */
    private readonly followedCalendars: IFollowedCalendars,
  ) {
    super(queries);
  }

  async execute(
    { listingId = null, acceptLanguage = null, skip = [] }: ChecklistQuery,
    context: ExecutionContext,
  ): Promise<IResult<ListingChecklistView>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const first = acceptLanguage?.split(',')[0]?.split(';')[0]?.trim();
    const asked = first && first !== '*' ? first : null;
    const { language, texts: written } = textsFor(asked ?? (await this.hosts.languageOf(by.data.value)));
    // The settings are offered as the list stands, the accepted ones after the shared ones (ADR 124).
    const labelled = settingLanguageOf(language);
    const texts: ChecklistTexts = {
      ...written,
      settingLabels: Object.fromEntries(
        (await listedSettings(this.proposals)).map(each => [each.name, each.labels[labelled]]),
      ),
    };
    const site = this.site.replace(/\/+$/, '');
    if (!listingId) return Result.ok(beforeTheDraft(language, texts, site));

    const listing = await this.queries.findView(listingId, acceptLanguage, 'host');
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    const permission =
      listing.organisationId === null
        ? null
        : await this.collaborators.permissionIn(by.data.value, listing.organisationId);
    if (listing.hostId !== by.data.value && permission !== 'owner' && permission !== 'manager') {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }
    if (listing.status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    const registration = CityRegistrationRule.create(await this.cityRegistrations.registrationOf(listing.city));
    if (registration.isFailure()) return registration;
    const termsAccepted = acceptedTerms(await this.termsAcceptances.of(by.data.value)).isSuccess();
    const cityTax = await this.cityTouristTaxes.ruleOn(listing.city, dayOf(this.clock()));
    const followsOutsideCalendars = await this.followedCalendars.followsOutsideCalendars(listing.id);

    return Result.ok(
      checklistOf(
        listing,
        { registration: registration.data, termsAccepted, cityTax, followsOutsideCalendars },
        language,
        texts,
        site,
        skip,
      ),
    );
  }
}

const linksOf = listingPages;

const settingOptions = (texts: ChecklistTexts) =>
  Object.entries(texts.settingLabels).map(([value, label]) => ({ value, label }));

const amenityOptions = (texts: ChecklistTexts) => AMENITIES.map(value => ({ value, label: texts.amenities[value] }));

const policyOptions = (texts: ChecklistTexts) =>
  Object.values(CancellationPolicy).map(value => ({ value, label: texts.policies[value] }));

const PRICE_FIELDS = (texts: ChecklistTexts): ChecklistFieldView[] => [
  { name: 'nightlyPrice', label: texts.fields.nightlyPrice, unit: 'cents', min: ListingDescription.NIGHTLY_PRICE_MIN },
  { name: 'cleaningFee', label: texts.fields.cleaningFee, unit: 'cents', min: ListingDescription.CLEANING_FEE_MIN },
];

/** The journey before the listing exists: drafting it asks the address, the capacity and the prices at once. */
function beforeTheDraft(language: string, texts: ChecklistTexts, site: string): ListingChecklistView {
  const steps: ChecklistStepView[] = CHECKLIST_STEPS.map(key => ({
    key,
    state: 'missing',
    required: key === 'review',
    current: {},
    tool: key === 'location' ? 'draft_listing' : TOOLS[key],
  }));
  return {
    listingId: null,
    status: null,
    digest: null,
    language,
    progress: { done: 0, total: steps.length },
    steps,
    publishBlockers: [],
    next: {
      step: 'location',
      question: texts.start,
      kind: 'address',
      fields: [
        { name: 'address', label: texts.fields.address },
        {
          name: 'capacity',
          label: texts.fields.capacity,
          unit: 'guests',
          min: ListingDescription.CAPACITY_MIN,
          max: ListingDescription.CAPACITY_MAX,
        },
        ...PRICE_FIELDS(texts),
      ],
      options: policyOptions(texts),
      suggested: { value: { cancellationPolicy: CancellationPolicy.MODERATE }, reason: texts.reasons.policy },
    },
    preview: null,
    links: linksOf(site, null),
  };
}

const TOOLS: Record<ChecklistStepKey, string> = {
  location: 'locate_listing',
  layout: 'describe_listing',
  amenities: 'declare_amenities',
  settings: 'declare_settings',
  pricing: 'describe_listing',
  rules: 'declare_house_rules',
  texts: 'describe_listing',
  photos: 'upload_listing_photos',
  registration: 'set_registration_number',
  arrival: 'set_arrival_instructions',
  visibility: 'set_listing_visibility',
  review: 'request_approval',
};

/** The checklist of an existing listing, from what it holds and the facts publishing reads. */
export function checklistOf(
  listing: ListingView,
  facts: Facts,
  language: string,
  texts: ChecklistTexts,
  site: string,
  skip: readonly string[] = [],
): ListingChecklistView {
  const links = linksOf(site, listing.id);
  const published = listing.status === ListingStatus.PUBLISHED;
  const rooms = Rooms.create(listing).data;
  // A listing hosted for free needs no registration number: nothing is let (the free-hosting storm).
  const registrationRequired = !listing.free && facts.registration.value.required;
  const registered = listing.free || facts.registration.accepts(listing.registrationNumber);

  const blockers: ChecklistBlockerView[] = [];
  if (!published) {
    if (listing.suspendedBy === SuspendedBy.MODERATION)
      blockers.push(blocker('ListingIsSuspendedByModeration', 'site', texts));
    if (!facts.termsAccepted) blockers.push(blocker('TermsNotAccepted', 'site', texts));
    if (!registered)
      blockers.push(
        blocker(
          listing.registrationNumber === null ? 'RegistrationNumberRequired' : 'RegistrationNumberDoesNotMatch',
          'assistant',
          texts,
        ),
      );
  }

  const step = (
    key: ChecklistStepKey,
    state: ChecklistStepState,
    current: Record<string, unknown>,
    required = false,
  ): ChecklistStepView => ({ key, state, required, current, tool: TOOLS[key] });
  // A listing that follows outside calendars and takes bookings at once is advised, never made, to take them on request: the other
  // sites read its calendar only every few hours (the calendar-sync-health storm). The host keeps instant booking if they choose it.
  const advice = onRequestAdvice(listing, facts, texts);

  const steps: ChecklistStepView[] = [
    step('location', listing.location ? 'done' : 'missing', {
      city: listing.city,
      country: listing.country,
      latitude: listing.location?.latitude ?? null,
      longitude: listing.location?.longitude ?? null,
    }),
    step('layout', rooms?.complete ? 'done' : 'missing', {
      capacity: listing.capacity,
      bedrooms: listing.bedrooms,
      beds: listing.beds,
      bathrooms: listing.bathrooms,
    }),
    step('amenities', listing.amenities.length ? 'done' : 'missing', { amenities: listing.amenities }),
    // Never required: a listing with no setting is published, and found by every search that names none (ADR 122).
    step('settings', listing.settings.length ? 'done' : 'missing', { settings: listing.settings }),
    step('pricing', 'done', {
      free: listing.free,
      freeMaxNights: listing.freeMaxNights,
      freeCardRequired: listing.freeCardRequired,
      nightlyPrice: listing.nightlyPrice,
      cleaningFee: listing.cleaningFee,
      currency: listing.currency,
      touristTax: facts.cityTax
        ? { source: 'city', rule: facts.cityTax }
        : { source: 'host', perGuestPerNight: listing.touristTax },
    }),
    {
      ...step('rules', listing.houseRulesDeclared || published ? 'done' : 'defaulted', {
        cancellationPolicy: listing.cancellationPolicy,
        bookingMode: listing.bookingMode,
        minNights: listing.minNights,
        maxNights: listing.maxNights,
        ...listing.houseRules,
      }),
      ...(advice ? { suggested: advice } : {}),
    },
    step('texts', listing.description.trim() ? 'done' : 'missing', {
      title: listing.title,
      description: listing.description,
      language: listing.language,
    }),
    step('photos', listing.photos.length ? 'done' : 'missing', { photos: listing.photos.length }),
    step(
      'registration',
      registered ? 'done' : 'missing',
      { registrationNumber: listing.registrationNumber, requiredByTown: registrationRequired },
      registrationRequired,
    ),
    // Recommended, never required: the traveller gets them the day before the arrival (feature arrival-held-payout).
    step('arrival', listing.arrivalInstructions ? 'done' : 'missing', {
      instructions: listing.arrivalInstructions,
      timeZone: listing.timeZone,
      timeZoneSet: listing.timeZoneSet,
      timeZoneFrom: listing.timeZoneFrom,
      checkInFrom: listing.houseRules.checkInFrom,
    }),
    // Never required: a listing is listed until its host unlists it (the unlisted-listing storm).
    step('visibility', listing.visibilitySet || published ? 'done' : 'defaulted', {
      visibility: listing.visibility,
    }),
    step(
      'review',
      published ? 'done' : blockers.some(each => each.resolvedBy !== 'assistant') ? 'blocked' : 'missing',
      { status: listing.status },
      true,
    ),
  ];

  const first =
    steps.find(
      each => each.state !== 'done' && each.state !== 'blocked' && (each.required || !skip.includes(each.key)),
    ) ?? null;
  return {
    listingId: listing.id,
    status: listing.status,
    digest: digestOfListing(listing),
    language,
    progress: { done: steps.filter(each => each.state === 'done').length, total: steps.length },
    steps,
    publishBlockers: blockers,
    next: first ? questionOf(first.key, listing, facts, texts, links) : null,
    preview: previewOf(listing, facts.cityTax, texts, links.preview),
    links,
  };
}

/** The advice to take bookings on request, for a listing that follows outside calendars and takes them at once; none otherwise. */
function onRequestAdvice(
  listing: ListingView,
  facts: Facts,
  texts: ChecklistTexts,
): { value: { bookingMode: 'request' }; reason: string } | null {
  if (!facts.followsOutsideCalendars || listing.bookingMode !== 'instant') return null;
  return { value: { bookingMode: 'request' }, reason: texts.reasons.outsideCalendars };
}

function blocker(code: string, resolvedBy: ChecklistBlockerView['resolvedBy'], texts: ChecklistTexts) {
  return { code, message: texts.blockers[code] ?? code, resolvedBy };
}

function questionOf(
  key: ChecklistStepKey,
  listing: ListingView,
  facts: Facts,
  texts: ChecklistTexts,
  links: ListingChecklistView['links'],
): ChecklistQuestionView {
  const question = texts.questions[key];
  switch (key) {
    case 'location':
      return { step: key, question, kind: 'address', fields: [{ name: 'address', label: texts.fields.address }] };
    case 'layout':
      return {
        step: key,
        question,
        kind: 'number',
        fields: [
          {
            name: 'capacity',
            label: texts.fields.capacity,
            unit: 'guests',
            min: ListingDescription.CAPACITY_MIN,
            max: ListingDescription.CAPACITY_MAX,
          },
          ...(['bedrooms', 'beds', 'bathrooms'] as const).map(name => ({
            name,
            label: texts.fields[name],
            unit: 'rooms' as const,
            min: 0,
            max: Rooms.MAX,
          })),
        ],
      };
    case 'amenities':
      return { step: key, question, kind: 'multi_choice', options: amenityOptions(texts) };
    case 'settings':
      return { step: key, question, kind: 'multi_choice', options: settingOptions(texts) };
    case 'pricing':
      return {
        step: key,
        question,
        kind: 'number',
        fields: PRICE_FIELDS(texts),
        ...(facts.cityTax ? { suggested: { value: facts.cityTax, reason: texts.reasons.cityTax } } : {}),
      };
    case 'rules': {
      const advice = onRequestAdvice(listing, facts, texts);
      return {
        step: key,
        question,
        kind: 'confirm',
        suggested: {
          value: {
            cancellationPolicy: listing.cancellationPolicy,
            bookingMode: advice ? advice.value.bookingMode : listing.bookingMode,
            minNights: listing.minNights,
            maxNights: listing.maxNights,
            ...listing.houseRules,
          },
          reason: advice ? `${texts.reasons.policy} ${advice.reason}` : texts.reasons.policy,
        },
      };
    }
    case 'texts':
      return { step: key, question, kind: 'confirm' };
    case 'photos':
      return {
        step: key,
        question,
        kind: 'upload',
        url: links.photos,
        tool: TOOLS.photos,
        acceptedMimeTypes: [...LISTING_PHOTO_TYPES],
        maxFileSizeBytes: ListingPhotoFile.MAX_BYTES,
        remainingSlots: Math.max(0, MAX_LISTING_PHOTOS - listing.photos.length),
        fallbackTool: 'open_photo_upload_link',
        fallbackUrl: links.photos,
      };
    case 'registration':
      return { step: key, question, kind: 'text' };
    case 'arrival':
      return { step: key, question, kind: 'text' };
    case 'visibility':
      return {
        step: key,
        question,
        kind: 'choice',
        options: (['listed', 'unlisted'] as const).map(value => ({ value, label: texts.visibilities[value] })),
        suggested: { value: 'listed', reason: texts.reasons.visibility },
      };
    case 'review':
      return { step: key, question, kind: 'confirm', url: links.preview };
  }
}
