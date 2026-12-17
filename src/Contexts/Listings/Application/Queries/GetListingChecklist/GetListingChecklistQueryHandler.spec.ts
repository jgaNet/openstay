import { CityRegistrationRule } from '@Contexts/Listings/Domain/Listing/CityRegistrationRule';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { SuspendedBy } from '@Contexts/Listings/Domain/Listing/SuspendedBy';

import { textsFor } from './ChecklistTexts';
import { checklistOf } from './GetListingChecklistQueryHandler';

const SITE = 'https://akoste.example';
const { texts } = textsFor('fr');
const paris = CityRegistrationRule.create({ required: true, pattern: '\\d{13}' }).data as CityRegistrationRule;

const draft: ListingView = {
  id: 'listing-1',
  hostId: 'host-1',
  title: 'Studio Montmartre',
  description: '',
  language: 'fr',
  defaultLanguage: 'fr',
  city: 'Paris',
  country: 'FR',
  capacity: 2,
  bedrooms: null,
  beds: null,
  bathrooms: null,
  nightlyPrice: 9000,
  free: false,
  freeMaxNights: null,
  freeCardRequired: false,
  eventVenue: null,
  cleaningFee: 0,
  currency: 'EUR',
  cancellationPolicy: CancellationPolicy.FLEXIBLE,
  status: ListingStatus.DRAFT,
  suspendedBy: null,
  minNights: 1,
  maxNights: 365,
  touristTax: 0,
  bookingMode: 'instant',
  amenities: [],
  settings: [],
  proposedSettings: [],
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  houseRulesDeclared: false,
  timeZone: 'Europe/Paris',
  timeZoneSet: false,
  timeZoneFrom: 'country',
  arrivalInstructions: null,
  localTips: null,
  visibility: 'listed',
  visibilitySet: false,
  location: null,
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: { checkInDays: [], checkOutDays: [] },
  organisationId: null,
  verified: false,
  verifiedAt: null,
  registrationNumber: null,
  photos: [],
};

const facts = { registration: CityRegistrationRule.unset(), termsAccepted: true, cityTax: null };
const stateOf = (checklist: ReturnType<typeof checklistOf>, key: string) =>
  checklist.steps.find(step => step.key === key)!.state;

describe('the checklist of a listing (get_listing_checklist)', () => {
  it('asks the first step not done, steps over the optional ones the host left for later, never over a required one', () => {
    const fresh = checklistOf(draft, facts, 'fr', texts, SITE);
    expect(fresh.next?.step).toBe('location');
    expect(fresh.publishBlockers).toEqual([]);
    expect(stateOf(fresh, 'rules')).toBe('defaulted');

    const later = checklistOf(draft, facts, 'fr', texts, SITE, [
      'location',
      'layout',
      'amenities',
      'settings',
      'rules',
      'texts',
    ]);
    expect(later.next?.step).toBe('photos');
    // The photos are imported first, from the files the host sends, where the client passes files; the upload link and the host's
    // page are the way left to a client that does not (feature import-listing-photos).
    expect(later.next).toMatchObject({
      kind: 'upload',
      tool: 'upload_listing_photos',
      acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxFileSizeBytes: 10_485_760,
      remainingSlots: 20,
      fallbackTool: 'open_photo_upload_link',
      fallbackUrl: later.links.photos,
      url: later.links.photos,
    });
    expect(later.steps.find(step => step.key === 'photos')?.tool).toBe('upload_listing_photos');
    const settingsNext = checklistOf(draft, facts, 'fr', texts, SITE, ['location', 'layout', 'amenities']);
    expect(settingsNext.next).toMatchObject({ step: 'settings', kind: 'multi_choice' });
    expect(settingsNext.next?.options).toContainEqual({ value: 'countryside', label: 'Campagne' });
    expect(settingsNext.steps.find(step => step.key === 'settings')).toMatchObject({ required: false });
    const all = checklistOf(draft, facts, 'fr', texts, SITE, [
      'location',
      'layout',
      'amenities',
      'settings',
      'rules',
      'texts',
      'photos',
      'arrival',
      'visibility',
      'review',
    ]);
    expect(all.next?.step).toBe('review');
  });

  it('asks whether the listing shows in the search, listed by default, and counts the host’s choice, even of the default, as answered', () => {
    const almost = checklistOf(draft, facts, 'en', textsFor('en').texts, SITE, [
      'location',
      'layout',
      'amenities',
      'settings',
      'rules',
      'texts',
      'photos',
      'arrival',
    ]);
    expect(almost.next).toMatchObject({
      step: 'visibility',
      kind: 'choice',
      options: [
        { value: 'listed', label: 'listed in search' },
        { value: 'unlisted', label: 'unlisted: left out of search' },
      ],
      suggested: { value: 'listed' },
    });
    expect(almost.steps.find(step => step.key === 'visibility')).toMatchObject({
      state: 'defaulted',
      required: false,
      tool: 'set_listing_visibility',
      current: { visibility: 'listed' },
    });
    expect(
      stateOf(
        checklistOf({ ...draft, visibility: 'listed', visibilitySet: true }, facts, 'en', texts, SITE),
        'visibility',
      ),
    ).toBe('done');
  });

  it('names what blocks the publication and who resolves it: the registration by the assistant, the terms and moderation on the site', () => {
    const inParis = checklistOf(draft, { ...facts, registration: paris }, 'fr', texts, SITE);
    expect(inParis.publishBlockers.map(each => [each.code, each.resolvedBy])).toEqual([
      ['RegistrationNumberRequired', 'assistant'],
    ]);
    expect(inParis.steps.find(step => step.key === 'registration')).toMatchObject({ state: 'missing', required: true });
    expect(stateOf(inParis, 'review')).toBe('missing');

    const wrong = checklistOf(
      { ...draft, registrationNumber: '123' },
      { ...facts, registration: paris },
      'fr',
      texts,
      SITE,
    );
    expect(wrong.publishBlockers.map(each => each.code)).toEqual(['RegistrationNumberDoesNotMatch']);

    const refused = checklistOf(
      { ...draft, status: ListingStatus.SUSPENDED, suspendedBy: SuspendedBy.MODERATION },
      { ...facts, termsAccepted: false },
      'fr',
      texts,
      SITE,
    );
    expect(refused.publishBlockers.map(each => [each.code, each.resolvedBy])).toEqual([
      ['ListingIsSuspendedByModeration', 'site'],
      ['TermsNotAccepted', 'site'],
    ]);
    expect(stateOf(refused, 'review')).toBe('blocked');
    expect(refused.links.edit).toBe(`${SITE}/host/#listing-1`);
  });

  it('has nothing to block once published, and the rules kept as they are count as declared', () => {
    const published = checklistOf(
      { ...draft, status: ListingStatus.PUBLISHED },
      { ...facts, registration: paris, termsAccepted: false },
      'fr',
      texts,
      SITE,
    );
    expect(published.publishBlockers).toEqual([]);
    expect([stateOf(published, 'rules'), stateOf(published, 'visibility'), stateOf(published, 'review')]).toEqual([
      'done',
      'done',
      'done',
    ]);
  });
});

describe('the checklist of a listing that follows outside calendars (the calendar-sync-health storm)', () => {
  const rulesOf = (checklist: ReturnType<typeof checklistOf>) => checklist.steps.find(step => step.key === 'rules')!;
  const following = { ...facts, followsOutsideCalendars: true };

  it('advises bookings on request on the booking-mode step, with its reason, and asks it so', () => {
    const checklist = checklistOf(draft, following, 'fr', textsFor('fr').texts, SITE, [
      'location',
      'layout',
      'amenities',
      'settings',
    ]);
    expect(rulesOf(checklist).suggested).toEqual({
      value: { bookingMode: 'request' },
      reason: textsFor('fr').texts.reasons.outsideCalendars,
    });
    expect(checklist.next?.step).toBe('rules');
    expect(checklist.next?.suggested?.value).toMatchObject({ bookingMode: 'request' });
    expect(checklist.next?.suggested?.reason).toContain('calendriers extérieurs');
    expect(textsFor('en').texts.reasons.outsideCalendars).toContain('you may keep instant booking');
  });

  it('never blocks the publication, and keeps advising once the rules are declared', () => {
    const declared = checklistOf(
      { ...draft, houseRulesDeclared: true, status: ListingStatus.PUBLISHED },
      following,
      'fr',
      texts,
      SITE,
    );
    expect(declared.publishBlockers).toEqual([]);
    expect(stateOf(declared, 'rules')).toBe('done');
    expect(rulesOf(declared).current.bookingMode).toBe('instant');
    expect(rulesOf(declared).suggested?.value).toEqual({ bookingMode: 'request' });
  });

  it('says nothing to a listing on request already, nor to one that follows no outside calendar', () => {
    expect(rulesOf(checklistOf({ ...draft, bookingMode: 'request' }, following, 'fr', texts, SITE)).suggested).toBe(
      undefined,
    );
    const alone = checklistOf(draft, facts, 'fr', texts, SITE, ['location', 'layout', 'amenities', 'settings']);
    expect(rulesOf(alone).suggested).toBe(undefined);
    expect(alone.next?.suggested?.value).toMatchObject({ bookingMode: 'instant' });
  });
});
