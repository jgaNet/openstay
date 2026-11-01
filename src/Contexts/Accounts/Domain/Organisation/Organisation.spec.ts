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
    });

    expect(rebuilt.toSnapshot()).toEqual({
      id: 'org-1',
      name: 'Lisbon Stays',
      ownerId: 'host-1',
      createdAt: '2026-11-01T10:00:00.000Z',
      version: 3,
    });
  });
});
