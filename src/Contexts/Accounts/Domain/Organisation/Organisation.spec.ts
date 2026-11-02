import { Id } from '@Architecture/Domain';

import { Organisation } from './Organisation';
import { OrganisationCreatedEvent } from './OrganisationEvents';
import { OrganisationName } from './OrganisationName';

const name = (raw: string) => OrganisationName.create(raw).data!;

describe('OrganisationName', () => {
  it('is 1 to 100 characters once trimmed, and not only spaces', () => {
    expect(OrganisationName.create('   ').isFailure()).toBe(true);
    expect(OrganisationName.create('').isFailure()).toBe(true);
    expect(OrganisationName.create('x'.repeat(101)).isFailure()).toBe(true);
    expect(OrganisationName.create(42).isFailure()).toBe(true);

    expect(OrganisationName.create('  Casa Azul  ').data?.value).toBe('Casa Azul');
    expect(OrganisationName.create('x'.repeat(100)).isSuccess()).toBe(true);
  });
});

describe('Organisation', () => {
  it('is created by its owner, with an id of its own, and records that it was created', () => {
    const owner = Id.generate();
    const organisation = Organisation.create({ ownerId: owner, name: name('Casa Azul') });

    expect(organisation.ownerId.equals(owner)).toBe(true);
    expect(organisation.name.value).toBe('Casa Azul');
    expect(organisation.version).toBe(0);
    expect(organisation.pullDomainEvents()).toEqual([
      OrganisationCreatedEvent.set({ organisationId: organisation._id.value, ownerId: owner.value }),
    ]);
  });

  it('is rebuilt from storage without recording anything', () => {
    const stored = Organisation.fromSnapshot({
      id: Id.generate().value,
      name: 'Casa Azul',
      ownerId: Id.generate().value,
      version: 1,
    });

    expect(stored.pullDomainEvents()).toEqual([]);
    expect(stored.toSnapshot().name).toBe('Casa Azul');
    expect(() => Organisation.fromSnapshot({ id: 'a', name: '   ', ownerId: 'b', version: 1 })).toThrow();
  });
});
