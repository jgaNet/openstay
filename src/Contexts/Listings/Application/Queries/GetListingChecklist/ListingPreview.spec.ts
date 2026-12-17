import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

import { textsFor } from './ChecklistTexts';
import { previewOf } from './ListingPreview';

const URL = 'https://akoste.example/listing/#listing-1';
const listing: ListingView = {
  id: 'listing-1',
  hostId: 'host-1',
  title: 'Maison face à la mer',
  description: 'Sur le front de mer, à deux pas de la plage.',
  language: 'fr',
  defaultLanguage: 'fr',
  city: 'Châtelaillon-Plage',
  country: 'FR',
  capacity: 6,
  bedrooms: 3,
  beds: 4,
  bathrooms: 1,
  nightlyPrice: 14000,
  free: false,
  freeMaxNights: null,
  freeCardRequired: false,
  eventVenue: null,
  cleaningFee: 5000,
  currency: 'EUR',
  cancellationPolicy: CancellationPolicy.MODERATE,
  status: ListingStatus.DRAFT,
  suspendedBy: null,
  minNights: 2,
  maxNights: 28,
  touristTax: 0,
  bookingMode: 'request',
  amenities: ['garden', 'wifi'],
  settings: [],
  proposedSettings: [],
  houseRules: { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  houseRulesDeclared: true,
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
  registrationNumber: '17093000123AB',
  photos: [
    { id: 'p1', url: 'https://photos.example/p1.jpg' } as ListingView['photos'][number],
    { id: 'p2', url: 'https://photos.example/p2.jpg' } as ListingView['photos'][number],
  ],
};
const space = (text: string) => text.replace(/ | /g, ' ');

describe('the preview of a listing before its publication (get_listing_checklist)', () => {
  it('says the listing in the host’s words, every value the listing’s, with the page travellers will see', () => {
    const preview = previewOf(
      listing,
      { kind: 'per-guest-night', amount: 150, childrenUnder: 18 },
      textsFor('fr').texts,
      URL,
    );

    expect(preview).toMatchObject({ url: URL, coverPhoto: 'https://photos.example/p1.jpg' });
    expect(space(preview.summary).split('\n')).toEqual([
      '**Maison face à la mer** · Châtelaillon-Plage',
      '6 voyageurs · 3 chambres · 4 lits · 1 salle de bain',
      '',
      'Sur le front de mer, à deux pas de la plage.',
      '',
      '- Prix : 140,00 € par nuit, ménage 50,00 €',
      '- Taxe de séjour : 1,50 € par voyageur et par nuit, fixée par la commune',
      '- Annulation : Modérée · Réservation : sur demande · Séjour : 2 à 28 nuits',
      '- Arrivée dès 15:00, départ avant 11:00 · Animaux : oui · Fumeurs : non · Fêtes : non',
      '- Équipements : Wifi, Jardin',
      '- Photos : 2 (couverture : https://photos.example/p1.jpg)',
      "- Numéro d'enregistrement : 17093000123AB",
      '- Recherche : listée dans la recherche',
      '',
      `La fiche telle que les voyageurs la verront : ${URL}`,
    ]);
  });

  it('leaves out what is not counted yet, says what is missing, and writes each currency in its own minor unit', () => {
    const bare = {
      ...listing,
      bedrooms: null,
      beds: null,
      bathrooms: null,
      description: '',
      amenities: [],
      photos: [],
      registrationNumber: null,
      currency: 'JPY',
      nightlyPrice: 12000,
      cleaningFee: 0,
      touristTax: 200,
    };
    const summary = space(previewOf(bare, null, textsFor('en').texts, URL).summary);

    expect(summary).toContain('**Maison face à la mer** · Châtelaillon-Plage\n6 guests\n\n(no description yet)');
    expect(summary).toContain('- Price: JP¥12,000 per night, cleaning JP¥0');
    expect(summary).toContain('- Tourist tax: JP¥200 per guest and night');
    expect(summary).toContain(
      '- Amenities: none declared\n- Photos: none\n- Search: listed in search\n\nThe page as travellers will see it',
    );
    expect(space(previewOf({ ...bare, visibility: 'unlisted' }, null, textsFor('en').texts, URL).summary)).toContain(
      '- Search: unlisted: left out of search',
    );
    expect(previewOf(bare, null, textsFor('en').texts, URL).coverPhoto).toBeNull();

    const percent = previewOf(
      listing,
      { kind: 'percent', percent: 5, capPerGuestNight: 460, childrenUnder: null },
      textsFor('en').texts,
      URL,
    );
    expect(space(percent.summary)).toContain(
      "- Tourist tax: 5% of the night's price per guest, €4.60 at most, set by the town",
    );
  });
});
