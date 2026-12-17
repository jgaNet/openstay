import { ExperienceSnapshot } from './DTOs';
import { bindingOfSnapshot, bindingOfView, digestOfExperience } from './ExperienceDigest';
import { ExperienceView, photoViewOf, priceViewOf } from './ReadModels';

/**
 * What an approval of an operation on an experience binds to (ADR 100): the experience itself as it would be published. The handler
 * digests the experience as it is kept, its read as it is read in its own language: both are one digest, whatever order its stored
 * values come back in; a change of what it says, of its price or of its photos is another.
 */
const snapshot: ExperienceSnapshot = {
  id: 'exp-1',
  version: 3,
  accountId: 'alice',
  organisationId: null,
  status: 'draft',
  description: { defaultLanguage: 'fr', title: 'Balade en kayak', description: 'Deux heures', categories: ['nature'] },
  place: {
    latitude: 46.1591,
    longitude: -1.1517,
    address: 'Quai Duperré',
    city: 'La Rochelle',
    country: 'FR',
    timeZone: 'Europe/Paris',
  },
  access: { mode: 'external', bookingUrl: 'https://kayak.example' },
  openingHours: {
    week: { mon: [{ from: '09:00', to: '12:00' }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] },
    closedDates: ['2026-12-25'],
  },
  bestTimes: [{ months: [6, 7], from: '08:00', to: '10:00', crowd: 'quiet' }],
  photos: [
    { id: 'p1', key: 'k1', url: 'https://cdn/p1', type: 'image/jpeg', size: 10, addedAt: '2026-12-16T10:00:00.000Z' },
    { id: 'p2', key: 'k2', url: 'https://cdn/p2', type: 'image/png', size: 20, addedAt: '2026-12-16T10:00:00.000Z' },
  ] as ExperienceSnapshot['photos'],
  translations: [{ language: 'en', title: 'Kayak trip', description: 'Two hours' }],
  price: { free: false, perAdult: 2500, perChild: null, currency: 'EUR' } as ExperienceSnapshot['price'],
  draftedAt: '2026-12-16T10:00:00.000Z',
  publishedAt: null,
  unpublishedAt: null,
  archivedAt: null,
  suspendedAt: null,
};

/** The experience read in its own language, as the read model answers it. */
const read = (s: ExperienceSnapshot): ExperienceView => ({
  id: s.id,
  accountId: s.accountId,
  organisationId: s.organisationId,
  status: s.status,
  defaultLanguage: s.description!.defaultLanguage,
  language: s.description!.defaultLanguage,
  title: s.description!.title,
  description: s.description!.description,
  translations: s.translations.map(each => each.language),
  categories: s.description!.categories,
  location: s.place,
  access: s.access,
  openingHours: s.openingHours,
  bestTimes: s.bestTimes,
  photos: s.photos.map(photoViewOf),
  price: s.price ? priceViewOf(s.price) : null,
  draftedAt: s.draftedAt,
  publishedAt: s.publishedAt,
  unpublishedAt: s.unpublishedAt,
  archivedAt: s.archivedAt,
  suspendedAt: s.suspendedAt,
});

const digest = (s: ExperienceSnapshot) => digestOfExperience(bindingOfSnapshot(s));

describe('The digest of an experience (ADR 100)', () => {
  it('is the same from the experience as it is kept and from its read in its own language', () => {
    expect(digestOfExperience(bindingOfView(read(snapshot)))).toBe(digest(snapshot));
    expect(digest(snapshot)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not depend on the order its stored values come back in, nor on its version', () => {
    const reordered = {
      ...snapshot,
      version: 9,
      openingHours: { closedDates: ['2026-12-25'], week: { ...snapshot.openingHours!.week } },
      bestTimes: [{ crowd: 'quiet', to: '10:00', from: '08:00', months: [6, 7] }],
    } as ExperienceSnapshot;
    expect(digest(reordered)).toBe(digest(snapshot));
  });

  it('changes with what it says, its price, its photos’ order, its status and a suspension', () => {
    const changes: Partial<ExperienceSnapshot>[] = [
      { description: { ...snapshot.description!, title: 'Balade en canoë' } },
      { price: { free: true } },
      { photos: [...snapshot.photos].reverse() },
      { status: 'published' },
      { suspendedAt: '2026-12-17T10:00:00.000Z' },
      { access: { mode: 'free', bookingUrl: null } },
    ];
    for (const change of changes) expect(digest({ ...snapshot, ...change })).not.toBe(digest(snapshot));
  });
});
