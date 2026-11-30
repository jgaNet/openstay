import { Id } from '@Architecture/Domain';

import { EstablishmentActor } from '@Contexts/Hotels/Domain/Actor';

import { Establishment, OrganisationStanding } from './Establishment';
import {
  EstablishmentDescribedEvent,
  EstablishmentOpenedEvent,
  EstablishmentPublishedEvent,
} from './EstablishmentEvents';
import { EstablishmentDetails, checkDetails, checkPlace } from './EstablishmentRules';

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
const typeOf = (error: unknown) => (error as { type?: string }).type;

function opened(): Establishment {
  const result = Establishment.open({
    organisation: ORGANISATION,
    by: as('owner'),
    details: DETAILS,
    place: PLACE,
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
      Establishment.open({ organisation, by, details: DETAILS, place: PLACE, at: AT });
    expect(typeOf(open(as('viewer')).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf(open(as(null)).error)).toBe('NotAnEstablishmentManager');
    expect(typeOf(open(as('owner'), { ...ORGANISATION, traderDeclared: false }).error)).toBe(
      'TraderInformationRequired',
    );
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
