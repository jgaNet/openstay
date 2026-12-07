import { Id } from '@Architecture/Domain';

import { EstablishmentActor } from '@Contexts/Hotels/Domain/Actor';
import { NightState, Nights } from '@Contexts/Hotels/Domain/Nights';

import { CandidateListing, EstablishmentTerms, RoomType, UNITS_MAX } from './RoomType';
import {
  RoomTypeAddedEvent,
  RoomTypeDescribedEvent,
  RoomTypePriceSetEvent,
  RoomTypeTranslatedEvent,
  UnitAttachedEvent,
  UnitDetachedEvent,
  UnitsAddedEvent,
  UnitsBlockedEvent,
} from './RoomTypeEvents';
import {
  checkNightlyPrice,
  checkRoomType,
  checkRoomTypeText,
  checkTranslationLanguage,
  checkUnitCount,
} from './RoomTypeRules';

const AT = new Date('2026-11-30T10:00:00.000Z');
const ESTABLISHMENT: EstablishmentTerms = {
  id: 'est-1',
  organisationId: 'org-1',
  hostId: 'owner-1',
  city: 'Porto',
  country: 'PT',
  currency: 'EUR',
};
const as = (permission: EstablishmentActor['permission']): EstablishmentActor => ({ id: new Id('acc-1'), permission });
const DETAILS = { name: 'Double room', description: 'River view', capacity: 2 };
const typeOf = (error: unknown) => (error as { type?: string }).type;
const NIGHTS = Nights.create({ from: '2027-03-01', to: '2027-03-03' }).data as Nights;

function added(units = 0): RoomType {
  const roomType = RoomType.addType({
    establishment: ESTABLISHMENT,
    by: as('owner'),
    details: DETAILS,
    nightlyPrice: 9000,
    at: AT,
  }).data as RoomType;
  if (units > 0) roomType.addUnits(as('owner'), units, null, AT);
  roomType.pullDomainEvents();
  return roomType;
}

describe('RoomType (the hotels storm)', () => {
  it('is added by the owner or a manager, with the establishment’s place and no unit, and records it', () => {
    const result = RoomType.addType({
      establishment: ESTABLISHMENT,
      by: as('manager'),
      details: DETAILS,
      nightlyPrice: 9000,
      at: AT,
    });
    const roomType = result.data as RoomType;
    expect(roomType.toSnapshot()).toMatchObject({
      establishmentId: 'est-1',
      organisationId: 'org-1',
      hostId: 'owner-1',
      unitIds: [],
      currency: 'EUR',
    });
    expect(roomType.pullDomainEvents()).toEqual([
      RoomTypeAddedEvent.set({
        roomTypeId: roomType._id.value,
        establishmentId: 'est-1',
        by: 'acc-1',
        at: AT.toISOString(),
      }),
    ]);
    const refused = RoomType.addType({
      establishment: ESTABLISHMENT,
      by: as('viewer'),
      details: DETAILS,
      nightlyPrice: 9000,
      at: AT,
    });
    expect(typeOf(refused.error)).toBe('NotAnEstablishmentManager');
  });

  it('adds units in a batch, each with an id born here, announced with the type’s text and the establishment’s place', () => {
    const roomType = added();
    const result = roomType.addUnits(as('manager'), 3, null, AT);
    const unitIds = result.data as string[];
    expect(unitIds).toHaveLength(3);
    expect(new Set(unitIds).size).toBe(3);
    expect(roomType.unitIds).toEqual(unitIds);
    expect(roomType.pullDomainEvents()).toEqual([
      UnitsAddedEvent.set({
        roomTypeId: roomType._id.value,
        establishmentId: 'est-1',
        organisationId: 'org-1',
        hostId: 'owner-1',
        addedBy: 'acc-1',
        unitIds,
        title: 'Double room',
        description: 'River view',
        language: null,
        translations: [],
        capacity: 2,
        nightlyPrice: 9000,
        currency: 'EUR',
        city: 'Porto',
        country: 'PT',
        location: null,
        at: AT.toISOString(),
      }),
    ]);
    // Units added once the establishment is placed are announced at its point (the establishment-location storm).
    const placed = roomType.addUnits(as('owner'), 1, { latitude: 41.14, longitude: -8.61 }, AT);
    expect(roomType.pullDomainEvents()).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ unitIds: placed.data, location: { latitude: 41.14, longitude: -8.61 } }),
      }),
    ]);
    expect(typeOf(roomType.addUnits(as('viewer'), 1, null, AT).error)).toBe('NotAnEstablishmentManager');
    // A type written in a language announces its units in it: each unit listing takes it (the units are not in English by default).
    const french = RoomType.addType({
      establishment: ESTABLISHMENT,
      by: as('owner'),
      details: DETAILS,
      nightlyPrice: 9000,
      language: 'fr',
      at: AT,
    }).data as RoomType;
    expect(french.toSnapshot().language).toBe('fr');
    french.addUnits(as('owner'), 1, null, AT);
    expect(french.pullDomainEvents()).toEqual(
      expect.arrayContaining([expect.objectContaining({ payload: expect.objectContaining({ language: 'fr' }) })]),
    );
    expect(typeOf(roomType.addUnits(as('owner'), UNITS_MAX - 2, null, AT).error)).toBe('TooManyUnits');
  });

  it('is described and priced by the owner or a manager; the description and the price name the units they reach', () => {
    const roomType = added(2);
    expect(typeOf(roomType.setPrice(as('viewer'), 10000, AT).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf(roomType.describeType(as(null), DETAILS, AT).error)).toBe('NotAnEstablishmentManager');
    expect(roomType.describeType(as('owner'), { ...DETAILS, name: 'Twin' }, AT).isSuccess()).toBe(true);
    expect(roomType.setPrice(as('owner'), 10000, AT).isSuccess()).toBe(true);
    const id = roomType._id.value;
    expect(roomType.pullDomainEvents()).toEqual([
      RoomTypeDescribedEvent.set({
        roomTypeId: id,
        establishmentId: 'est-1',
        unitIds: roomType.unitIds,
        name: 'Twin',
        description: 'River view',
        capacity: 2,
        by: 'acc-1',
        at: AT.toISOString(),
      }),
      RoomTypePriceSetEvent.set({
        roomTypeId: id,
        unitIds: roomType.unitIds,
        nightlyPrice: 10000,
        currency: 'EUR',
        at: AT.toISOString(),
      }),
    ]);
    expect(roomType.toSnapshot()).toMatchObject({ name: 'Twin', nightlyPrice: 10000 });
  });

  it('attaches a listing of its organisation once, and detaches one of its units', () => {
    const roomType = added();
    const listing: CandidateListing = { id: 'listing-1', organisationId: 'org-1', archived: false };
    const attach = (raw = listing, already = false) => roomType.attachUnit(as('owner'), raw, already, null, AT);
    expect(typeOf(attach({ ...listing, organisationId: 'org-2' }).error)).toBe('ListingNotInOrganisation');
    expect(typeOf(attach({ ...listing, organisationId: null }).error)).toBe('ListingNotInOrganisation');
    expect(typeOf(attach({ ...listing, archived: true }).error)).toBe('ListingArchived');
    expect(typeOf(attach(listing, true).error)).toBe('ListingAlreadyAUnit');
    expect(typeOf(roomType.attachUnit(as('viewer'), listing, false, null, AT).error)).toBe('NotAnEstablishmentManager');
    expect(roomType.attachUnit(as('owner'), listing, false, { latitude: 41.14, longitude: -8.61 }, AT).data).toBe(
      'listing-1',
    );
    expect(typeOf(attach().error)).toBe('ListingAlreadyAUnit');
    expect(typeOf(roomType.detachUnit(as('owner'), 'listing-2', AT).error)).toBe('NotAUnitOfTheType');
    expect(roomType.detachUnit(as('manager'), 'listing-1', AT).data).toBe('listing-1');
    expect(roomType.unitIds).toEqual([]);
    const id = roomType._id.value;
    expect(roomType.pullDomainEvents()).toEqual([
      UnitAttachedEvent.set({
        roomTypeId: id,
        listingId: 'listing-1',
        location: { latitude: 41.14, longitude: -8.61 },
        by: 'acc-1',
        at: AT.toISOString(),
      }),
      UnitDetachedEvent.set({ roomTypeId: id, listingId: 'listing-1', by: 'acc-1', at: AT.toISOString() }),
    ]);
  });

  it('blocks the first units free on every night, in its order, and refuses by name when fewer are free', () => {
    const roomType = added(3);
    const [a, b, c] = roomType.unitIds;
    const states = new Map<string, NightState[]>([
      [a, ['free', 'booked']],
      [b, ['free', 'free']],
      [c, ['free', 'free']],
    ]);
    expect(typeOf(roomType.blockUnits(as('owner'), 3, NIGHTS, states, AT).error)).toBe('NotEnoughFreeUnits');
    expect(typeOf(roomType.blockUnits(as('viewer'), 1, NIGHTS, states, AT).error)).toBe('NotAnEstablishmentManager');
    expect(roomType.blockUnits(as('owner'), 2, NIGHTS, states, AT).data).toEqual([b, c]);
    expect(roomType.pullDomainEvents()).toEqual([
      UnitsBlockedEvent.set({
        roomTypeId: roomType._id.value,
        unitIds: [b, c],
        from: '2027-03-01',
        to: '2027-03-03',
        by: 'acc-1',
        at: AT.toISOString(),
      }),
    ]);
  });

  it('is rebuilt from its snapshot, records nothing, and throws on a corrupted one', () => {
    const roomType = added(2);
    const again = RoomType.fromSnapshot({ ...roomType.toSnapshot(), version: 4 });
    expect(again.toSnapshot()).toEqual({ ...roomType.toSnapshot(), version: 4 });
    expect(again.pullDomainEvents()).toEqual([]);
    const [unit] = roomType.unitIds;
    expect(() => RoomType.fromSnapshot({ ...roomType.toSnapshot(), unitIds: [unit, unit] })).toThrow();
  });

  it('holds its values to their rules, each refused by name', () => {
    expect(typeOf(checkRoomType({ ...DETAILS, name: ' ' }).error)).toBe('InvalidRoomTypeName');
    expect(typeOf(checkRoomType({ ...DETAILS, description: 'x'.repeat(5001) }).error)).toBe(
      'InvalidRoomTypeDescription',
    );
    expect(typeOf(checkRoomType({ ...DETAILS, capacity: 0 }).error)).toBe('InvalidRoomTypeCapacity');
    expect(typeOf(checkRoomType({ ...DETAILS, capacity: 1.5 }).error)).toBe('InvalidRoomTypeCapacity');
    expect(typeOf(checkNightlyPrice(99).error)).toBe('InvalidRoomTypePrice');
    expect(checkNightlyPrice(100).data).toBe(100);
    expect(typeOf(checkUnitCount(51).error)).toBe('InvalidUnitCount');
    expect(checkUnitCount(50).data).toBe(50);
  });
});

describe('RoomType in other languages (the hotel-translations storm)', () => {
  const portuguese = () => {
    const roomType = RoomType.addType({
      establishment: ESTABLISHMENT,
      by: as('owner'),
      details: DETAILS,
      nightlyPrice: 9000,
      language: 'pt',
      at: AT,
    }).data as RoomType;
    roomType.addUnits(as('owner'), 2, null, AT);
    roomType.pullDomainEvents();
    return roomType;
  };

  it('is written in another language by the owner or a manager, naming its units; the same text again records nothing', () => {
    const roomType = portuguese();
    expect(
      typeOf(roomType.translateType(as('viewer'), { language: 'fr', name: 'Double', description: '' }, AT).error),
    ).toBe('NotAnEstablishmentManager');
    const french = { language: 'fr', name: 'Chambre double', description: 'Vue sur le fleuve' };
    expect(roomType.translateType(as('manager'), french, AT).isSuccess()).toBe(true);
    expect(roomType.translations).toEqual([french]);
    expect(roomType.pullDomainEvents()).toEqual([
      RoomTypeTranslatedEvent.set({
        roomTypeId: roomType._id.value,
        establishmentId: 'est-1',
        unitIds: roomType.unitIds,
        ...french,
        by: 'acc-1',
        at: AT.toISOString(),
      }),
    ]);
    roomType.translateType(as('owner'), french, AT);
    expect(roomType.pullDomainEvents()).toEqual([]);
    // Written again in that language, its text there is replaced, in its place.
    roomType.translateType(as('owner'), { language: 'en', name: 'Double room', description: 'River view' }, AT);
    roomType.translateType(as('owner'), { ...french, name: 'Chambre double, vue' }, AT);
    expect(roomType.translations.map(each => [each.language, each.name])).toEqual([
      ['fr', 'Chambre double, vue'],
      ['en', 'Double room'],
    ]);
  });

  it('takes a text in its own language as its own name and description, and announces new units with every translation', () => {
    const roomType = portuguese();
    roomType.translateType(as('owner'), { language: 'pt', name: 'Quarto duplo', description: 'Vista rio' }, AT);
    expect(roomType.toSnapshot()).toMatchObject({
      name: 'Quarto duplo',
      description: 'Vista rio',
      capacity: 2,
      translations: [],
    });
    roomType.translateType(as('owner'), { language: 'en', name: 'Double room', description: 'River view' }, AT);
    roomType.pullDomainEvents();
    roomType.addUnits(as('owner'), 1, null, AT);
    expect(roomType.pullDomainEvents()).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          title: 'Quarto duplo',
          language: 'pt',
          translations: [{ language: 'en', name: 'Double room', description: 'River view' }],
        }),
      }),
    ]);
    // Rebuilt from its snapshot, it keeps them.
    expect(RoomType.fromSnapshot(roomType.toSnapshot()).translations).toEqual(roomType.translations);
  });

  it('without a language of its own, takes its own text written in a language as saying which language it is in', () => {
    const roomType = RoomType.addType({
      establishment: ESTABLISHMENT,
      by: as('owner'),
      details: DETAILS,
      nightlyPrice: 9000,
      at: AT,
    }).data as RoomType;
    roomType.pullDomainEvents();
    roomType.translateType(as('owner'), { language: 'pt', name: 'Quarto duplo', description: 'Vista rio' }, AT);
    expect(roomType.language).toBeNull();
    roomType.translateType(as('owner'), { language: 'en', ...DETAILS }, AT);
    expect(roomType.language).toBe('en');
    expect(roomType.translations).toEqual([{ language: 'pt', name: 'Quarto duplo', description: 'Vista rio' }]);
    expect(roomType.pullDomainEvents()).toHaveLength(2);
    expect(RoomType.fromSnapshot(roomType.toSnapshot()).language).toBe('en');
  });

  it('holds a translation’s language and text to their rules, each refused by name', () => {
    expect(checkTranslationLanguage(' en-gb ').data).toBe('en-GB');
    expect(typeOf(checkTranslationLanguage('français').error)).toBe('InvalidRoomTypeLanguage');
    expect(typeOf(checkTranslationLanguage(undefined).error)).toBe('InvalidRoomTypeLanguage');
    expect(typeOf(checkRoomTypeText({ name: ' ', description: '' }).error)).toBe('InvalidRoomTypeName');
    expect(typeOf(checkRoomTypeText({ name: 'A', description: 'x'.repeat(5001) }).error)).toBe(
      'InvalidRoomTypeDescription',
    );
  });
});
