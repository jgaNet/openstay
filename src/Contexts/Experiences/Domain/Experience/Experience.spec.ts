import { Id } from '@Architecture/Domain';

import { ExperienceSnapshot } from './DTOs';
import { Experience } from './Experience';
import { checkAccess, checkDescription, checkPlace, checkPrice, checkTranslation } from './ExperienceRules';
import { ExperienceActor, Permission } from './Organiser';

const NOW = new Date('2026-12-16T10:00:00.000Z');
const LATER = new Date('2026-12-17T10:00:00.000Z');
const ACCEPTED = { current: 'v1', accepted: 'v1' };
const typeOf = (error: unknown) => (error as { type?: string }).type;
const recorded = (experience: Experience) => experience.pullDomainEvents().map(event => event.constructor.name);

const account = (id: string, permission: Permission | null = null): ExperienceActor => ({ id: new Id(id), permission });

const description = {
  defaultLanguage: 'fr',
  title: 'Balade en kayak',
  description: 'Deux heures autour du Vieux-Port',
  categories: ['nature', 'sport'],
};
const place = {
  latitude: 46.1591,
  longitude: -1.1517,
  address: 'Quai Duperré',
  city: 'La Rochelle',
  country: 'FR',
  timeZone: 'Europe/Paris',
};

function drafted(organisationId: string | null = null, by = account('alice', organisationId ? 'owner' : null)) {
  return Experience.draft({ by, organisationId, at: NOW }).data as Experience;
}

function ready(experience: Experience, by = account('alice')): Experience {
  experience.describe(by, checkDescription(description).data!, NOW);
  experience.locate(by, checkPlace(place).data!, NOW);
  experience.setAccess(by, checkAccess({ mode: 'free' }).data!, NOW);
  experience.price(by, checkPrice({ free: true }).data!, NOW);
  return experience;
}

describe('Experience (the experience-catalog storm)', () => {
  it('is drafted by an account for itself, with an id born here, and records ExperienceDrafted', () => {
    const experience = drafted();
    expect(experience.toSnapshot()).toMatchObject({
      accountId: 'alice',
      organisationId: null,
      status: 'draft',
      description: null,
      place: null,
      access: null,
      draftedAt: NOW.toISOString(),
      publishedAt: null,
      version: 0,
    });
    expect(experience._id.value).toBeTruthy();
    expect(recorded(experience)).toEqual(['ExperienceDraftedEvent']);
  });

  it('is drafted for an organisation by its owner or a manager, never by a viewer or a stranger (NotAnExperienceOrganiser)', () => {
    expect(Experience.draft({ by: account('m', 'manager'), organisationId: 'org-1', at: NOW }).isSuccess()).toBe(true);
    expect(Experience.draft({ by: account('o', 'owner'), organisationId: 'org-1', at: NOW }).isSuccess()).toBe(true);
    expect(typeOf(Experience.draft({ by: account('v', 'viewer'), organisationId: 'org-1', at: NOW }).error)).toBe(
      'NotAnExperienceOrganiser',
    );
    expect(typeOf(Experience.draft({ by: account('x'), organisationId: 'org-1', at: NOW }).error)).toBe(
      'NotAnExperienceOrganiser',
    );
  });

  it('is described, placed, given an access mode and published by its organiser, each recording its fact', () => {
    const experience = drafted();
    recorded(experience);
    ready(experience);
    expect(experience.publish(account('alice'), ACCEPTED, LATER).isSuccess()).toBe(true);
    expect(recorded(experience)).toEqual([
      'ExperienceDescribedEvent',
      'ExperienceLocatedEvent',
      'ExperienceAccessSetEvent',
      'ExperiencePricedEvent',
      'ExperiencePublishedEvent',
    ]);
    expect(experience.toSnapshot()).toMatchObject({
      status: 'published',
      publishedAt: LATER.toISOString(),
      description: { defaultLanguage: 'fr', title: 'Balade en kayak', categories: ['nature', 'sport'] },
      place: { city: 'La Rochelle', timeZone: 'Europe/Paris' },
      access: { mode: 'free', bookingUrl: null },
      price: { free: true },
    });
  });

  it('refuses every change by an account that is not its organiser, and by a viewer of its organisation', () => {
    const mine = drafted();
    const stranger = account('bob');
    expect(typeOf(mine.describe(stranger, checkDescription(description).data!, NOW).error)).toBe(
      'NotAnExperienceOrganiser',
    );
    expect(typeOf(mine.locate(stranger, checkPlace(place).data!, NOW).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf(mine.setAccess(stranger, checkAccess({ mode: 'free' }).data!, NOW).error)).toBe(
      'NotAnExperienceOrganiser',
    );
    expect(typeOf(ready(mine).publish(stranger, ACCEPTED, NOW).error)).toBe('NotAnExperienceOrganiser');

    const ours = drafted('org-1');
    expect(typeOf(ours.describe(account('v', 'viewer'), checkDescription(description).data!, NOW).error)).toBe(
      'NotAnExperienceOrganiser',
    );
    // The account that drafted it for the organisation acts as what it is to the organisation now.
    expect(typeOf(ours.describe(account('alice', null), checkDescription(description).data!, NOW).error)).toBe(
      'NotAnExperienceOrganiser',
    );
    expect(ours.describe(account('m', 'manager'), checkDescription(description).data!, NOW).isSuccess()).toBe(true);
  });

  it('is published only once its checklist is complete, each missing step refused by its own name', () => {
    const by = account('alice');
    const experience = drafted();
    expect(typeOf(experience.publish(by, ACCEPTED, NOW).error)).toBe('ExperienceDescriptionMissing');
    experience.describe(by, checkDescription(description).data!, NOW);
    expect(typeOf(experience.publish(by, ACCEPTED, NOW).error)).toBe('ExperienceLocationMissing');
    experience.locate(by, checkPlace(place).data!, NOW);
    expect(typeOf(experience.publish(by, ACCEPTED, NOW).error)).toBe('ExperienceAccessMissing');
    experience.setAccess(by, checkAccess({ mode: 'external', bookingUrl: 'https://kayak.example/book' }).data!, NOW);
    expect(typeOf(experience.publish(by, ACCEPTED, NOW).error)).toBe('ExperiencePriceMissing');
    experience.price(by, checkPrice({ free: false, perAdult: 2500, currency: 'EUR' }).data!, NOW);
    expect(experience.status).toBe('draft');
    expect(experience.publish(by, ACCEPTED, NOW).isSuccess()).toBe(true);
  });

  it('is published only by a publisher who accepted the terms in force (TermsNotAccepted), and only once (ExperienceCannotBePublished)', () => {
    const experience = ready(drafted());
    expect(typeOf(experience.publish(account('alice'), { current: 'v2', accepted: 'v1' }, NOW).error)).toBe(
      'TermsNotAccepted',
    );
    expect(typeOf(experience.publish(account('alice'), { current: 'v2', accepted: null }, NOW).error)).toBe(
      'TermsNotAccepted',
    );
    expect(experience.publish(account('alice'), { current: null, accepted: null }, NOW).isSuccess()).toBe(true);
    expect(typeOf(experience.publish(account('alice'), ACCEPTED, NOW).error)).toBe('ExperienceCannotBePublished');
  });

  it('round-trips through its snapshot, recording nothing, and refuses corrupted data by throwing', () => {
    const experience = ready(drafted('org-1', account('alice', 'manager')), account('alice', 'manager'));
    const snapshot = experience.toSnapshot();
    const rebuilt = Experience.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(recorded(rebuilt)).toEqual([]);

    const corrupt = (change: Partial<ExperienceSnapshot>) => () => Experience.fromSnapshot({ ...snapshot, ...change });
    expect(corrupt({ status: 'gone' as never })).toThrow('Corrupted experience');
    expect(corrupt({ accountId: '' })).toThrow('Corrupted experience');
    expect(corrupt({ description: { ...snapshot.description!, categories: [] } })).toThrow('Corrupted experience');
    expect(corrupt({ place: { ...snapshot.place!, timeZone: 'Mars/Olympus' } })).toThrow('Corrupted experience');
    expect(corrupt({ access: { mode: 'external', bookingUrl: null } })).toThrow('Corrupted experience');
    expect(corrupt({ status: 'published', publishedAt: null })).toThrow('Corrupted experience');
    expect(corrupt({ status: 'archived', archivedAt: null })).toThrow('Corrupted experience');
    expect(corrupt({ price: { free: false, perAdult: 0, perChild: null, currency: 'EUR' } })).toThrow(
      'Corrupted experience',
    );
    expect(corrupt({ translations: [{ language: 'fr', title: 'Kayak', description: 'Le port' }] })).toThrow(
      'Corrupted experience',
    );
    expect(corrupt({ translations: [{ language: 'en', title: ' ', description: 'The harbour' }] })).toThrow(
      'Corrupted experience',
    );
    // Published before a price was required, an experience is still read.
    expect(
      Experience.fromSnapshot({ ...snapshot, status: 'published', publishedAt: NOW.toISOString(), price: null }).status,
    ).toBe('published');
  });

  it('is translated by its organiser into another language than its default one, a translation in a language replacing it', () => {
    const by = account('alice');
    const experience = drafted();
    const english = checkTranslation({
      language: 'en',
      title: 'Kayak tour',
      description: 'Two hours round the harbour',
    }).data!;
    expect(typeOf(experience.translate(by, english, NOW).error)).toBe('ExperienceDescriptionMissing');
    experience.describe(by, checkDescription(description).data!, NOW);
    recorded(experience);

    expect(typeOf(experience.translate(account('bob'), english, NOW).error)).toBe('NotAnExperienceOrganiser');
    const french = checkTranslation({ language: 'FR', title: 'Kayak', description: 'Le port' }).data!;
    expect(typeOf(experience.translate(by, french, NOW).error)).toBe('TranslationInDefaultLanguage');
    expect(experience.translate(by, english, NOW).isSuccess()).toBe(true);
    const german = checkTranslation({ language: 'de', title: 'Kajaktour', description: 'Zwei Stunden' }).data!;
    expect(experience.translate(by, german, NOW).isSuccess()).toBe(true);
    const again = checkTranslation({ language: 'en', title: 'Kayaking', description: 'Round the harbour' }).data!;
    expect(experience.translate(by, again, LATER).isSuccess()).toBe(true);
    expect(recorded(experience)).toEqual([
      'ExperienceTranslatedEvent',
      'ExperienceTranslatedEvent',
      'ExperienceTranslatedEvent',
    ]);
    expect(experience.toSnapshot().translations).toEqual([
      { language: 'de', title: 'Kajaktour', description: 'Zwei Stunden' },
      { language: 'en', title: 'Kayaking', description: 'Round the harbour' },
    ]);

    // Described again in English, its English text is its own: the English translation is dropped.
    experience.describe(by, checkDescription({ ...description, defaultLanguage: 'en' }).data!, LATER);
    expect(experience.toSnapshot().translations.map(each => each.language)).toEqual(['de']);
  });

  it('is priced by its organiser, free or per adult and per child in a known currency, a price replacing the one it had', () => {
    const by = account('alice');
    const experience = drafted();
    recorded(experience);
    expect(typeOf(experience.price(account('bob'), checkPrice({ free: true }).data!, NOW).error)).toBe(
      'NotAnExperienceOrganiser',
    );
    expect(
      experience
        .price(by, checkPrice({ free: false, perAdult: 2500, perChild: 1000, currency: 'EUR' }).data!, NOW)
        .isSuccess(),
    ).toBe(true);
    expect(experience.toSnapshot().price).toEqual({ free: false, perAdult: 2500, perChild: 1000, currency: 'EUR' });
    expect(experience.price(by, checkPrice({ free: true }).data!, NOW).isSuccess()).toBe(true);
    expect(experience.toSnapshot().price).toEqual({ free: true });
    expect(recorded(experience)).toEqual(['ExperiencePricedEvent', 'ExperiencePricedEvent']);
  });

  it('is unpublished once published (ExperienceNotPublished otherwise), and published again once its checklist and terms hold', () => {
    const by = account('alice');
    const experience = ready(drafted());
    expect(typeOf(experience.unpublish(by, NOW).error)).toBe('ExperienceNotPublished');
    experience.publish(by, ACCEPTED, NOW);
    recorded(experience);

    expect(typeOf(experience.unpublish(account('bob'), LATER).error)).toBe('NotAnExperienceOrganiser');
    expect(experience.unpublish(by, LATER).isSuccess()).toBe(true);
    expect(experience.toSnapshot()).toMatchObject({ status: 'unpublished', unpublishedAt: LATER.toISOString() });
    expect(typeOf(experience.unpublish(by, LATER).error)).toBe('ExperienceNotPublished');
    expect(typeOf(experience.publish(by, { current: 'v2', accepted: 'v1' }, LATER).error)).toBe('TermsNotAccepted');
    expect(experience.publish(by, ACCEPTED, LATER).isSuccess()).toBe(true);
    expect(experience.toSnapshot()).toMatchObject({ status: 'published', publishedAt: LATER.toISOString() });
    expect(recorded(experience)).toEqual(['ExperienceUnpublishedEvent', 'ExperiencePublishedEvent']);
  });

  it('is archived from any status but archived, for good: every change is refused (ExperienceIsArchived)', () => {
    const by = account('alice');
    for (const status of ['draft', 'published', 'unpublished'] as const) {
      const experience = ready(drafted());
      if (status !== 'draft') experience.publish(by, ACCEPTED, NOW);
      if (status === 'unpublished') experience.unpublish(by, NOW);
      recorded(experience);
      expect(typeOf(experience.archive(account('bob'), LATER).error)).toBe('NotAnExperienceOrganiser');
      expect(experience.archive(by, LATER).isSuccess()).toBe(true);
      expect(experience.toSnapshot()).toMatchObject({ status: 'archived', archivedAt: LATER.toISOString() });
      expect(recorded(experience)).toEqual(['ExperienceArchivedEvent']);
    }

    const archived = ready(drafted());
    recorded(archived);
    archived.archive(by, NOW);
    const before = archived.toSnapshot();
    const refusals = [
      archived.archive(by, LATER),
      archived.publish(by, ACCEPTED, LATER),
      archived.unpublish(by, LATER),
      archived.describe(by, checkDescription(description).data!, LATER),
      archived.translate(by, checkTranslation({ language: 'en', title: 'Kayak', description: 'Harbour' }).data!, LATER),
      archived.locate(by, checkPlace(place).data!, LATER),
      archived.setAccess(by, checkAccess({ mode: 'free' }).data!, LATER),
      archived.price(by, checkPrice({ free: true }).data!, LATER),
      archived.setOpeningHours(by, null, LATER),
      archived.setBestTimes(by, [], LATER),
      archived.photoRoomFor(by),
      archived.reorderPhotos(by, [], LATER),
      archived.removePhoto(by, 'photo-1', LATER),
      archived.occurrencesChangeableBy(by),
    ];
    expect(refusals.map(refusal => typeOf(refusal.error))).toEqual(refusals.map(() => 'ExperienceIsArchived'));
    // Its organiser side is told so; anyone else is told they are not its organiser.
    expect(typeOf(archived.occurrencesChangeableBy(account('bob')).error)).toBe('NotAnExperienceOrganiser');
    expect(archived.toSnapshot()).toEqual(before);
    expect(recorded(archived)).toEqual(['ExperienceArchivedEvent']);
  });
});

describe('The rules of an experience (the experience-catalog storm)', () => {
  it('checks a description: a language tag, a title of 1 to 100 characters, a description of 1 to 5,000', () => {
    expect(checkDescription({ ...description, defaultLanguage: 'EN-gb' }).data).toMatchObject({
      defaultLanguage: 'en-GB',
    });
    expect(checkDescription({ ...description, title: '  Kayak  ' }).data?.title).toBe('Kayak');
    expect(typeOf(checkDescription({ ...description, defaultLanguage: 'french' }).error)).toBe('InvalidLanguage');
    expect(typeOf(checkDescription({ ...description, title: '   ' }).error)).toBe('InvalidTitle');
    expect(typeOf(checkDescription({ ...description, title: 'x'.repeat(101) }).error)).toBe('InvalidTitle');
    expect(typeOf(checkDescription({ ...description, description: '' }).error)).toBe('InvalidDescription');
    expect(typeOf(checkDescription({ ...description, description: 'x'.repeat(5001) }).error)).toBe(
      'InvalidDescription',
    );
  });

  it('takes one to three distinct categories of the closed list, and refuses anything else as InvalidCategories', () => {
    expect(checkDescription({ ...description, categories: ['shows-and-concerts'] }).isSuccess()).toBe(true);
    for (const categories of [
      [],
      ['nature', 'sport', 'family', 'culture'],
      ['nature', 'nature'],
      ['beaches'],
      'nature',
      [3],
    ]) {
      expect(typeOf(checkDescription({ ...description, categories }).error)).toBe('InvalidCategories');
    }
  });

  it('checks a place: a point in range, an address, a city, a known country and a time zone of the tz database', () => {
    expect(checkPlace({ ...place, address: '  Quai  ' }).data?.address).toBe('Quai');
    expect(typeOf(checkPlace({ ...place, latitude: 91 }).error)).toBe('InvalidLocation');
    expect(typeOf(checkPlace({ ...place, longitude: -180.5 }).error)).toBe('InvalidLocation');
    expect(typeOf(checkPlace({ ...place, address: ' ' }).error)).toBe('InvalidAddress');
    expect(typeOf(checkPlace({ ...place, city: '' }).error)).toBe('InvalidCity');
    expect(typeOf(checkPlace({ ...place, country: 'fr' }).error)).toBe('InvalidCountry');
    expect(typeOf(checkPlace({ ...place, country: 'BR' }).error)).toBe('InvalidCountry');
    expect(typeOf(checkPlace({ ...place, timeZone: 'Paris' }).error)).toBe('InvalidTimeZone');
    expect(typeOf(checkPlace({ ...place, timeZone: 'Europe/Nowhere' }).error)).toBe('InvalidTimeZone');
  });

  it('checks a translation as a description: a language tag, a title of 1 to 100 characters, a description of 1 to 5,000', () => {
    const translation = { language: 'en-gb', title: '  Kayak tour ', description: 'Two hours' };
    expect(checkTranslation(translation).data).toEqual({
      language: 'en-GB',
      title: 'Kayak tour',
      description: 'Two hours',
    });
    expect(typeOf(checkTranslation({ ...translation, language: 'english' }).error)).toBe('InvalidLanguage');
    expect(typeOf(checkTranslation({ ...translation, title: ' ' }).error)).toBe('InvalidTitle');
    expect(typeOf(checkTranslation({ ...translation, title: 'x'.repeat(101) }).error)).toBe('InvalidTitle');
    expect(typeOf(checkTranslation({ ...translation, description: '' }).error)).toBe('InvalidDescription');
    expect(typeOf(checkTranslation({ ...translation, description: 'x'.repeat(5001) }).error)).toBe(
      'InvalidDescription',
    );
  });

  it('takes a price free, or per adult above 0 and per child from 0 or none, whole, in a currency Akoste knows', () => {
    expect(checkPrice({ free: true, perAdult: 12 }).data).toEqual({ free: true });
    expect(checkPrice({ free: false, perAdult: 2500, currency: 'EUR' }).data).toEqual({
      free: false,
      perAdult: 2500,
      perChild: null,
      currency: 'EUR',
    });
    expect(checkPrice({ free: false, perAdult: 3000, perChild: 0, currency: 'JPY' }).data).toMatchObject({
      perChild: 0,
    });
    for (const price of [
      { free: false, perAdult: 0, currency: 'EUR' },
      { free: false, currency: 'EUR' },
      { free: false, perAdult: 12.5, currency: 'EUR' },
      { free: false, perAdult: 100_000_001, currency: 'EUR' },
      { free: false, perAdult: 2500, perChild: -1, currency: 'EUR' },
      { free: false, perAdult: 2500, perChild: 1.5, currency: 'EUR' },
      { free: 'no' },
    ]) {
      expect(typeOf(checkPrice(price).error)).toBe('InvalidPrice');
    }
    expect(typeOf(checkPrice({ free: false, perAdult: 2500, currency: 'USD' }).error)).toBe('UnknownCurrency');
    expect(typeOf(checkPrice({ free: false, perAdult: 2500 }).error)).toBe('UnknownCurrency');
  });

  it('takes free or external access, external with an https address only', () => {
    expect(checkAccess({ mode: 'free', bookingUrl: 'https://ignored.example' }).data).toEqual({
      mode: 'free',
      bookingUrl: null,
    });
    expect(checkAccess({ mode: 'external', bookingUrl: 'https://kayak.example/book?x=1' }).data).toEqual({
      mode: 'external',
      bookingUrl: 'https://kayak.example/book?x=1',
    });
    expect(typeOf(checkAccess({ mode: 'akoste' }).error)).toBe('UnknownAccessMode');
    expect(typeOf(checkAccess({ mode: 'invitation' }).error)).toBe('UnknownAccessMode');
    expect(typeOf(checkAccess({ mode: 'external' }).error)).toBe('BookingAddressMissing');
    expect(typeOf(checkAccess({ mode: 'external', bookingUrl: '  ' }).error)).toBe('BookingAddressMissing');
    expect(typeOf(checkAccess({ mode: 'external', bookingUrl: 'http://kayak.example' }).error)).toBe(
      'InvalidBookingAddress',
    );
    expect(typeOf(checkAccess({ mode: 'external', bookingUrl: 'not a url' }).error)).toBe('InvalidBookingAddress');
    expect(typeOf(checkAccess({ mode: 'external', bookingUrl: `https://a.example/${'x'.repeat(2000)}` }).error)).toBe(
      'InvalidBookingAddress',
    );
  });
});
