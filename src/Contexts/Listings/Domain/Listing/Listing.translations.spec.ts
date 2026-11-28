import { Id } from '@Architecture/Domain';

import { Language } from './Language';
import { Listing } from './Listing';
import { ListingTranslation } from './ListingTranslation';
import { ListingDescription } from './ListingDescription';
import { ListingStatus } from './ListingStatus';

const description = (title = 'A flat by the harbour') =>
  ListingDescription.create({
    title,
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const stranger = { id: new Id('someone-else'), managesOrganisation: false };
const language = (tag: string) => Language.create(tag).data as Language;
const translation = (tag: string, title: string, text = 'Texte') =>
  ListingTranslation.create({ language: language(tag), title, description: text }).data as ListingTranslation;

describe('Listing languages (feature 85)', () => {
  it('is made in English, with no description and no translation', () => {
    const listing = Listing.create({ hostId: host, description: description() });

    expect(listing.defaultLanguage.tag).toBe('en');
    expect(listing.descriptionText).toBe('');
    expect(listing.translations).toEqual([]);
    expect(listing.toSnapshot()).toMatchObject({ defaultLanguage: 'en', description: '', translations: [] });
  });

  it('writes a text in a language other than the default, replacing the text of that language when written again', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    listing.pullDomainEvents();

    expect(listing.translate(asHost, translation('fr', 'Un appartement', 'Bien')).isSuccess()).toBe(true);
    expect(listing.translate(asHost, translation('fr', 'Un appartement au port', 'Très bien')).isSuccess()).toBe(true);

    expect(listing.translations.map(each => [each.language.tag, each.title, each.description])).toEqual([
      ['fr', 'Un appartement au port', 'Très bien'],
    ]);
    expect(listing.description.value.title).toBe('A flat by the harbour');
    expect(listing.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['ListingTranslatedEvent', { listingId: expect.any(String), language: 'fr' }],
      ['ListingTranslatedEvent', { listingId: expect.any(String), language: 'fr' }],
    ]);
  });

  it("writes the default language into the listing's own title and description", () => {
    const listing = Listing.create({ hostId: host, description: description() });

    expect(listing.translate(asHost, translation('en', 'A harbour flat', 'Quiet')).isSuccess()).toBe(true);

    expect(listing.description.value.title).toBe('A harbour flat');
    expect(listing.descriptionText).toBe('Quiet');
    expect(listing.translations).toEqual([]);
  });

  it('is refused for a stranger, and for an archived listing, which then changes no more', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    expect(listing.translate(stranger, translation('fr', 'Un')).isFailure()).toBe(true);

    listing.archive(asHost);
    expect(listing.translate(asHost, translation('fr', 'Un')).isFailure()).toBe(true);
    expect(listing.setDefaultLanguage(asHost, language('fr')).isFailure()).toBe(true);
  });

  it('is made default only in a language it has a text in; the former default stays as a translation', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    listing.translate(asHost, translation('fr', 'Un appartement', 'Bien'));
    listing.translate(asHost, translation('en', 'A harbour flat', 'Quiet'));
    listing.pullDomainEvents();

    expect(listing.setDefaultLanguage(asHost, language('de')).isFailure()).toBe(true);
    expect(listing.setDefaultLanguage(asHost, language('fr')).isSuccess()).toBe(true);

    expect(listing.defaultLanguage.tag).toBe('fr');
    expect(listing.description.value.title).toBe('Un appartement');
    expect(listing.descriptionText).toBe('Bien');
    expect(listing.translations.map(each => [each.language.tag, each.title, each.description])).toEqual([
      ['en', 'A harbour flat', 'Quiet'],
    ]);
    expect(listing.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['ListingDefaultLanguageSetEvent', { listingId: expect.any(String), language: 'fr' }],
    ]);
  });

  it('records nothing when the default is asked again, and keeps the other fields of the listing', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    listing.pullDomainEvents();

    expect(listing.setDefaultLanguage(asHost, language('en')).isSuccess()).toBe(true);
    expect(listing.pullDomainEvents()).toEqual([]);

    listing.translate(asHost, translation('fr', 'Un'));
    listing.setDefaultLanguage(asHost, language('fr'));
    expect(listing.description.value.city).toBe('Lisbon');
    expect(listing.status).toBe(ListingStatus.DRAFT);
  });

  it('keeps its texts through a snapshot, and refuses a stored text that is not valid', () => {
    const listing = Listing.create({ hostId: host, description: description() });
    listing.translate(asHost, translation('pt-BR', 'Um apartamento', 'Calmo'));
    listing.setDefaultLanguage(asHost, language('pt-BR'));

    const again = Listing.fromSnapshot({ ...listing.toSnapshot(), version: 1 });
    expect(again.toSnapshot()).toMatchObject({
      defaultLanguage: 'pt-BR',
      title: 'Um apartamento',
      description: 'Calmo',
      translations: [{ language: 'en', title: 'A flat by the harbour', description: '' }],
    });

    expect(() => Listing.fromSnapshot({ ...listing.toSnapshot(), version: 1, defaultLanguage: 'portuguese' })).toThrow(
      /unknown default language/,
    );
  });
});
