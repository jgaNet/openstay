import { OrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationName';
import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';

function textOf(raw: string): string | undefined {
  const parsed = OrganisationName.create(raw);
  return parsed.isFailure() ? undefined : parsed.data.text;
}

describe('OrganisationName', () => {
  it('keeps a name of 1 to 100 characters, without its surrounding spaces', () => {
    expect(textOf('  Lisbon Stays  ')).toBe('Lisbon Stays');
    expect(OrganisationName.create('a').isSuccess()).toBe(true);
    expect(OrganisationName.create('é'.repeat(100)).isSuccess()).toBe(true);
  });

  it('refuses a name that is blank, or longer than 100 characters', () => {
    expect(OrganisationName.create('').isFailure()).toBe(true);
    expect(OrganisationName.create('     ').isFailure()).toBe(true);
    expect(OrganisationName.create('x'.repeat(101)).isFailure()).toBe(true);
  });
});

describe('Organisation', () => {
  it('registers an organisation under its owner, and records its creation', () => {
    const registered = Organisation.register({ name: 'Lisbon Stays', ownerId: 'host-1' });
    if (registered.isFailure()) throw new Error('a name of 1 to 100 characters is kept');
    const created = registered.data;
    expect(created.ownerId).toBe('host-1');
    expect(created.name).toBe('Lisbon Stays');
    expect(created._id.value).toEqual(expect.any(String));
    const events = created.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({ organisationId: created._id.value, ownerId: 'host-1' });
  });

  it('refuses a name it cannot keep, and records nothing', () => {
    const refused = Organisation.register({ name: '  ', ownerId: 'host-1' });
    expect(refused.isFailure()).toBe(true);
  });

  it('rebuilds from storage without recording anything', () => {
    const rebuilt = Organisation.fromSnapshot({
      id: 'org-1',
      name: 'Lisbon Stays',
      ownerId: 'host-1',
      createdAt: '2026-11-01T10:00:00.000Z',
      version: 3,
      members: [{ accountId: 'guest-1', permission: 'manager' }],
    });

    expect(rebuilt.toSnapshot()).toEqual({
      id: 'org-1',
      name: 'Lisbon Stays',
      ownerId: 'host-1',
      createdAt: '2026-11-01T10:00:00.000Z',
      version: 3,
      members: [{ accountId: 'guest-1', permission: 'manager' }],
    });
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
  });
});

describe('Organisation members', () => {
  function organisation() {
    const registered = Organisation.register({ name: 'Lisbon Stays', ownerId: 'host-1' });
    if (registered.isFailure()) throw new Error('a name of 1 to 100 characters is kept');
    registered.data.pullDomainEvents();
    return registered.data;
  }

  it('brings a member in as a manager or a viewer, and records it once', () => {
    const org = organisation();
    expect(org.addMember({ actorId: 'host-1', accountId: 'guest-1', permission: 'viewer' }).isSuccess()).toBe(true);
    expect(org.permissionOf('guest-1')).toBe('viewer');

    const events = org.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['MemberAddedEvent']);
    expect(events[0].payload).toEqual({ organisationId: org._id.value, accountId: 'guest-1', permission: 'viewer' });
  });

  it('changes the permission of a member added again, and records nothing when it is the same', () => {
    const org = organisation();
    org.addMember({ actorId: 'host-1', accountId: 'guest-1', permission: 'viewer' });
    org.pullDomainEvents();

    org.addMember({ actorId: 'host-1', accountId: 'guest-1', permission: 'manager' });
    expect(org.members).toEqual([{ accountId: 'guest-1', permission: 'manager' }]);
    expect(org.pullDomainEvents().map(event => event.constructor.name)).toEqual(['MemberPermissionChangedEvent']);

    org.addMember({ actorId: 'host-1', accountId: 'guest-1', permission: 'manager' });
    expect(org.pullDomainEvents()).toHaveLength(0);
  });

  it('lets only the owner bring members in or remove them, and refuses the owner as a member', () => {
    const org = organisation();
    expect(org.addMember({ actorId: 'guest-1', accountId: 'guest-2', permission: 'viewer' }).isFailure()).toBe(true);
    expect(org.addMember({ actorId: 'host-1', accountId: 'host-1', permission: 'viewer' }).isFailure()).toBe(true);
    org.addMember({ actorId: 'host-1', accountId: 'guest-1', permission: 'viewer' });
    expect(org.removeMember({ actorId: 'guest-1', accountId: 'guest-1' }).isFailure()).toBe(true);
    expect(org.permissionOf('guest-1')).toBe('viewer');
  });

  it('removes a member at once, and refuses an account that is no member', () => {
    const org = organisation();
    org.addMember({ actorId: 'host-1', accountId: 'guest-1', permission: 'manager' });
    org.pullDomainEvents();

    expect(org.removeMember({ actorId: 'host-1', accountId: 'guest-1' }).isSuccess()).toBe(true);
    expect(org.permissionOf('guest-1')).toBeNull();
    expect(org.pullDomainEvents().map(event => event.constructor.name)).toEqual(['MemberRemovedEvent']);
    expect(org.removeMember({ actorId: 'host-1', accountId: 'guest-1' }).isFailure()).toBe(true);
  });
});
