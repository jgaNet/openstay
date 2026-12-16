import { Id } from '@Architecture/Domain';

import { ExperienceSnapshot } from './DTOs';
import { Experience } from './Experience';
import { checkAccess, checkDescription, checkPlace } from './ExperienceRules';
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
      'ExperiencePublishedEvent',
    ]);
    expect(experience.toSnapshot()).toMatchObject({
      status: 'published',
      publishedAt: LATER.toISOString(),
      description: { defaultLanguage: 'fr', title: 'Balade en kayak', categories: ['nature', 'sport'] },
      place: { city: 'La Rochelle', timeZone: 'Europe/Paris' },
      access: { mode: 'free', bookingUrl: null },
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
