import { Id } from '@Architecture/Domain';

import { Organisation } from './Organisation';
import {
  MemberAddedEvent,
  MemberPermissionChangedEvent,
  MemberRemovedEvent,
  OrganisationCreatedEvent,
} from './OrganisationEvents';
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
      members: [],
      version: 1,
    });

    expect(stored.pullDomainEvents()).toEqual([]);
    expect(stored.toSnapshot().name).toBe('Casa Azul');
    expect(() => Organisation.fromSnapshot({ id: 'a', name: '   ', ownerId: 'b', members: [], version: 1 })).toThrow();
  });

  describe('members', () => {
    const owner = Id.generate();
    const guest = Id.generate();
    const organisation = () => Organisation.create({ ownerId: owner, name: name('Casa Azul') });

    it('the owner brings an account in as a manager or a viewer, and records that it was added', () => {
      const org = organisation();
      org.pullDomainEvents();

      expect(org.addMember({ by: owner, accountId: guest, permission: 'viewer' }).isSuccess()).toBe(true);
      expect(org.permissionOf(guest)).toBe('viewer');
      expect(org.pullDomainEvents()).toEqual([
        MemberAddedEvent.set({ organisationId: org._id.value, accountId: guest.value, permission: 'viewer' }),
      ]);
    });

    it('adding a member again changes its permission, and records that it changed; the same permission records nothing', () => {
      const org = organisation();
      org.addMember({ by: owner, accountId: guest, permission: 'viewer' });
      org.pullDomainEvents();

      org.addMember({ by: owner, accountId: guest, permission: 'manager' });
      expect(org.permissionOf(guest)).toBe('manager');
      expect(org.pullDomainEvents()).toEqual([
        MemberPermissionChangedEvent.set({
          organisationId: org._id.value,
          accountId: guest.value,
          permission: 'manager',
        }),
      ]);

      org.addMember({ by: owner, accountId: guest, permission: 'manager' });
      expect(org.pullDomainEvents()).toEqual([]);
    });

    it('only the owner manages members, and the owner is no member', () => {
      const org = organisation();
      expect(org.addMember({ by: guest, accountId: guest, permission: 'viewer' }).isFailure()).toBe(true);
      expect(org.addMember({ by: owner, accountId: owner, permission: 'viewer' }).isFailure()).toBe(true);
      expect(org.permissionOf(guest)).toBeNull();
    });

    it('removing a member takes its permission away at once, and only a member can be removed', () => {
      const org = organisation();
      org.addMember({ by: owner, accountId: guest, permission: 'manager' });
      org.pullDomainEvents();

      expect(org.removeMember({ by: guest, accountId: guest }).isFailure()).toBe(true);
      expect(org.removeMember({ by: owner, accountId: guest }).isSuccess()).toBe(true);
      expect(org.permissionOf(guest)).toBeNull();
      expect(org.pullDomainEvents()).toEqual([
        MemberRemovedEvent.set({ organisationId: org._id.value, accountId: guest.value }),
      ]);
      expect(org.removeMember({ by: owner, accountId: guest }).isFailure()).toBe(true);
    });
  });
});
