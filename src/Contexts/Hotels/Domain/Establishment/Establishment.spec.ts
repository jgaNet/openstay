import { Id } from '@Architecture/Domain';

import { EstablishmentActor } from '@Contexts/Hotels/Domain/Actor';

import { Establishment, OrganisationStanding } from './Establishment';
import {
  EstablishmentDescribedEvent,
  EstablishmentLocatedEvent,
  EstablishmentOpenedEvent,
  EstablishmentPublishedEvent,
  EstablishmentTranslatedEvent,
} from './EstablishmentEvents';
import { EstablishmentLocation } from './EstablishmentLocation';
import {
  EstablishmentDetails,
  checkDetails,
  checkEstablishmentLanguage,
  checkEstablishmentTranslationLanguage,
  checkPlace,
} from './EstablishmentRules';

const AT = new Date('2026-11-30T10:00:00.000Z');
const ORGANISATION: OrganisationStanding = { id: 'org-1', ownerId: 'owner-1', traderDeclared: true };
const as = (permission: EstablishmentActor['permission'], id = 'account-1'): EstablishmentActor => ({
  id: new Id(id),
  permission,
});
const DETAILS: EstablishmentDetails = {
  name: 'Hotel Azul',
  description: 'By the river',
  address: 'Rua Azul 1',
  receptionHours: { from: '07:00', to: '23:00' },
};
const PLACE = { city: 'Porto', country: 'PT', currency: 'EUR' };
const COUNTRIES = ['FR', 'PT'];
const typeOf = (error: unknown) => (error as { type?: string }).type;

function opened(): Establishment {
  const result = Establishment.open({
    organisation: ORGANISATION,
    by: as('owner'),
    details: DETAILS,
    place: PLACE,
    countries: COUNTRIES,
    at: AT,
  });
  if (result.isFailure()) throw new Error('not opened');
  result.data.pullDomainEvents();
  return result.data;
}

describe('Establishment (the hotels storm)', () => {
  it('is opened a draft by the owner or a manager, hosted by the organisation’s owner, and records it', () => {
    const result = Establishment.open({
      organisation: ORGANISATION,
      by: as('manager'),
      details: DETAILS,
      place: PLACE,
      countries: COUNTRIES,
      at: AT,
    });
    expect(result.isSuccess()).toBe(true);
    const establishment = result.data as Establishment;
    expect(establishment.toSnapshot()).toMatchObject({
      organisationId: 'org-1',
      hostId: 'owner-1',
      status: 'draft',
      city: 'Porto',
      openedAt: AT.toISOString(),
      version: 0,
    });
    expect(establishment.pullDomainEvents()).toEqual([
      EstablishmentOpenedEvent.set({
        establishmentId: establishment._id.value,
        organisationId: 'org-1',
        openedBy: 'account-1',
        at: AT.toISOString(),
      }),
    ]);
  });

  it('is refused to a viewer or a stranger, and to an organisation whose owner declared no trader information', () => {
    const open = (by: EstablishmentActor, organisation = ORGANISATION) =>
      Establishment.open({ organisation, by, details: DETAILS, place: PLACE, countries: COUNTRIES, at: AT });
    expect(typeOf(open(as('viewer')).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf(open(as(null)).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf(open(as('owner'), { ...ORGANISATION, traderDeclared: false }).error)).toBe(
      'TraderInformationRequired',
    );
  });

  it('is opened only in a country a listing may be in, refused by name in any other (the room-type-description storm)', () => {
    const open = (country: string) =>
      Establishment.open({
        organisation: ORGANISATION,
        by: as('owner'),
        details: DETAILS,
        place: { ...PLACE, country },
        countries: COUNTRIES,
        at: AT,
      });
    expect(open('FR').isSuccess()).toBe(true);
    expect(typeOf(open('ZZ').error)).toBe('InvalidEstablishmentCountry');
    expect(typeOf(open('BR').error)).toBe('InvalidEstablishmentCountry');
  });

  it('is described and published by the owner or a manager; publishing again records nothing', () => {
    const establishment = opened();
    expect(typeOf(establishment.describe(as('viewer'), DETAILS, AT).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf(establishment.publish(as(null), AT).error)).toBe('NotAnEstablishmentManager');

    const described = establishment.describe(
      as('manager'),
      { ...DETAILS, name: 'Hotel Verde', receptionHours: null },
      AT,
    );
    expect(described.isSuccess()).toBe(true);
    expect(establishment.publish(as('owner'), AT).isSuccess()).toBe(true);
    expect(establishment.publish(as('owner'), AT).isSuccess()).toBe(true);
    const id = establishment._id.value;
    expect(establishment.pullDomainEvents()).toEqual([
      EstablishmentDescribedEvent.set({ establishmentId: id, by: 'account-1', at: AT.toISOString() }),
      EstablishmentPublishedEvent.set({ establishmentId: id, by: 'account-1', at: AT.toISOString() }),
    ]);
    expect(establishment.toSnapshot()).toMatchObject({
      name: 'Hotel Verde',
      receptionHours: null,
      status: 'published',
      publishedAt: AT.toISOString(),
    });
  });

  it('is rebuilt from its snapshot, records nothing, and throws on a corrupted one', () => {
    const establishment = opened();
    const again = Establishment.fromSnapshot({ ...establishment.toSnapshot(), version: 3 });
    expect(again.toSnapshot()).toEqual({ ...establishment.toSnapshot(), version: 3 });
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() =>
      Establishment.fromSnapshot({ ...establishment.toSnapshot(), status: 'gone' as unknown as 'draft' }),
    ).toThrow();
  });

  it('holds its values to their rules, each refused by name', () => {
    const details = (raw: Partial<Record<keyof EstablishmentDetails, unknown>>) =>
      typeOf(checkDetails({ ...DETAILS, ...raw }).error);
    expect(details({ name: '  ' })).toBe('InvalidEstablishmentName');
    expect(details({ name: 'x'.repeat(101) })).toBe('InvalidEstablishmentName');
    expect(details({ description: 'x'.repeat(5001) })).toBe('InvalidEstablishmentDescription');
    expect(details({ address: '' })).toBe('InvalidEstablishmentAddress');
    expect(details({ receptionHours: { from: '25:00', to: '23:00' } })).toBe('InvalidReceptionHours');
    expect(details({ receptionHours: { from: '10:00', to: '09:00' } })).toBe('InvalidReceptionHours');
    expect(checkDetails({ ...DETAILS, name: '  Hotel  ' }).data?.name).toBe('Hotel');

    const place = (raw: Partial<typeof PLACE>) => typeOf(checkPlace({ ...PLACE, ...raw }).error);
    expect(place({ city: ' ' })).toBe('InvalidEstablishmentCity');
    expect(place({ country: 'pt' })).toBe('InvalidEstablishmentCountry');
    expect(place({ currency: 'USD' })).toBe('InvalidCurrency');
    expect(checkPlace(PLACE).data).toEqual(PLACE);
  });
});

describe('Establishment on the map (the establishment-location storm)', () => {
  const point = (latitude: unknown, longitude: unknown) => EstablishmentLocation.create({ latitude, longitude });
  const PORTO = point(41.14, -8.61).data as EstablishmentLocation;

  it('has no place until the owner or a manager places it, naming the units of its room types; a viewer is refused', () => {
    const establishment = opened();
    expect(establishment.location).toBeNull();
    expect(establishment.toSnapshot().location).toBeNull();
    expect(typeOf(establishment.locate(as('viewer'), PORTO, ['u1'], AT).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf(establishment.locate(as(null), PORTO, ['u1'], AT).error)).toBe('NotAnEstablishmentManager');
    expect(establishment.pullDomainEvents()).toEqual([]);

    expect(establishment.locate(as('manager'), PORTO, ['u1', 'u2'], AT).data).toBe(establishment._id.value);
    expect(establishment.location).toEqual({ latitude: 41.14, longitude: -8.61 });
    expect(establishment.pullDomainEvents()).toEqual([
      EstablishmentLocatedEvent.set({
        establishmentId: establishment._id.value,
        unitIds: ['u1', 'u2'],
        latitude: 41.14,
        longitude: -8.61,
        by: 'account-1',
        at: AT.toISOString(),
      }),
    ]);
  });

  it('records nothing when placed again at the same point, and the new point when it is moved', () => {
    const establishment = opened();
    establishment.locate(as('owner'), PORTO, ['u1'], AT);
    establishment.pullDomainEvents();
    expect(establishment.locate(as('owner'), point(41.14, -8.61).data!, ['u1'], AT).isSuccess()).toBe(true);
    expect(establishment.pullDomainEvents()).toEqual([]);

    establishment.locate(as('owner'), point(-33.86, 151.2).data!, ['u1'], AT);
    expect(establishment.pullDomainEvents()).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ latitude: -33.86, longitude: 151.2 }) }),
    ]);
    expect(establishment.toSnapshot().location).toEqual({ latitude: -33.86, longitude: 151.2 });
  });

  it('refuses a point out of range or not a finite number by one name, and takes the edges', () => {
    for (const [latitude, longitude] of [
      [90.01, 0],
      [-91, 0],
      [0, 180.5],
      [0, -181],
      [Number.NaN, 0],
      [0, Number.POSITIVE_INFINITY],
      ['41', -8],
      [null, 0],
    ]) {
      expect(typeOf(point(latitude, longitude).error)).toBe('InvalidEstablishmentLocation');
    }
    expect(point(90, 180).isSuccess()).toBe(true);
    expect(point(-90, -180).isSuccess()).toBe(true);
  });

  it('is rebuilt with its place, recording nothing, and throws on a corrupted place', () => {
    const establishment = opened();
    establishment.locate(as('owner'), PORTO, [], AT);
    const again = Establishment.fromSnapshot(establishment.toSnapshot());
    expect(again.location).toEqual({ latitude: 41.14, longitude: -8.61 });
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() =>
      Establishment.fromSnapshot({ ...establishment.toSnapshot(), location: { latitude: 120, longitude: 0 } }),
    ).toThrow();
  });
});

describe('Establishment in other languages (the hotel-translations storm)', () => {
  const french = () => {
    const result = Establishment.open({
      organisation: ORGANISATION,
      by: as('owner'),
      details: DETAILS,
      place: PLACE,
      countries: COUNTRIES,
      language: 'fr',
      at: AT,
    });
    const establishment = result.data as Establishment;
    establishment.pullDomainEvents();
    return establishment;
  };

  it('keeps the language it was opened in, none when none was given', () => {
    expect(french().language).toBe('fr');
    expect(opened().language).toBeNull();
    expect(checkEstablishmentLanguage(undefined).data).toBeNull();
    expect(checkEstablishmentLanguage('PT-br').data).toBe('pt-BR');
    expect(typeOf(checkEstablishmentLanguage('portugais').error)).toBe('InvalidEstablishmentLanguage');
    expect(typeOf(checkEstablishmentTranslationLanguage(null).error)).toBe('InvalidEstablishmentLanguage');
  });

  it('is written in another language by the owner or a manager; in its own, it is its description; the same text records nothing', () => {
    const establishment = french();
    expect(typeOf(establishment.translate(as('viewer'), { language: 'en', description: 'x' }, AT).error)).toBe(
      'NotAnEstablishmentManager',
    );
    expect(establishment.translate(as('manager'), { language: 'en', description: 'On the quay' }, AT).isSuccess()).toBe(
      true,
    );
    expect(establishment.pullDomainEvents()).toEqual([
      EstablishmentTranslatedEvent.set({
        establishmentId: establishment._id.value,
        language: 'en',
        by: 'account-1',
        at: AT.toISOString(),
      }),
    ]);
    establishment.translate(as('owner'), { language: 'en', description: 'On the quay' }, AT);
    expect(establishment.pullDomainEvents()).toEqual([]);
    establishment.translate(as('owner'), { language: 'fr', description: 'Sur le quai' }, AT);
    const snapshot = establishment.toSnapshot();
    expect(snapshot).toMatchObject({
      description: 'Sur le quai',
      language: 'fr',
      translations: [{ language: 'en', description: 'On the quay' }],
    });
    expect(Establishment.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot);
  });

  it('without a language of its own, takes its own text written in a language as saying which language it is in', () => {
    const establishment = opened();
    establishment.pullDomainEvents();
    establishment.translate(as('owner'), { language: 'fr', description: 'Au bord du fleuve' }, AT);
    expect(establishment.language).toBeNull();
    establishment.translate(as('owner'), { language: 'en', description: DETAILS.description }, AT);
    expect(establishment.toSnapshot()).toMatchObject({
      description: DETAILS.description,
      language: 'en',
      translations: [{ language: 'fr', description: 'Au bord du fleuve' }],
    });
    expect(establishment.pullDomainEvents()).toHaveLength(2);
  });
});
