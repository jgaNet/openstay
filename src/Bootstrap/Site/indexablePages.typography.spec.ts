import { cityPage, citiesPage, listingPage, ListingRead } from './indexablePages';

// French keeps its signs with their words on the indexable pages too (ADR 166): Akoste's own words carry a no-break space before
// « : » and a narrow one before « ! ? ; »; what a host wrote is shown as written.
const listing: ListingRead = {
  id: 'l-1',
  title: 'Studio du port',
  description: 'Calme : double vitrage côté quai !',
  language: 'fr',
  city: 'Marseille',
  country: 'FR',
  capacity: 2,
  bedrooms: 1,
  beds: 1,
  bathrooms: 1,
  nightlyPrice: 9000,
  cleaningFee: 2500,
  currency: 'EUR',
  cancellationPolicy: 'flexible',
  amenities: [],
  settings: [],
  photos: [],
  location: null,
  verified: true,
};
const words = { amenity: {}, policy: {}, setting: {} };

/** The visible text of a page, without its markup, its structured data and what the host wrote. */
const ours = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(listing.description, '');

describe('French typography on the indexable pages (ADR 166)', () => {
  it('sets Akoste’s own French words with no-break spaces before their signs', () => {
    const page = listingPage(listing, null, words, 'fr');
    expect(page).toContain('Ménage\u00A0:');
    expect(page).toContain('selon les dates\u202F;');
    for (const html of [
      page,
      cityPage({ city: 'Marseille', country: 'FR', listings: [], establishments: [] }, 'fr'),
      citiesPage([{ city: 'Marseille', count: 1 }], 'fr'),
    ])
      expect(ours(html)).not.toMatch(/\p{L} [!?;:»]|« /u);
  });

  it('shows what the host wrote as written, and English as English', () => {
    expect(listingPage(listing, null, words, 'fr')).toContain('Calme : double vitrage côté quai !');
    expect(listingPage({ ...listing, language: 'en' }, null, words, 'en')).toContain('Cleaning: ');
  });
});
