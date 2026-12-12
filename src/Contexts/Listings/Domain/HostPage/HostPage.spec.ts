import { Id } from '@Architecture/Domain';

import { HostPage, HostPageOwner, listingsShownOn, ShowableListing } from './HostPage';
import { HostPageName } from './HostPageName';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

const host = { id: new Id('host-1'), managesOrganisation: false };
const stranger = { id: new Id('someone-else'), managesOrganisation: false };
const manager = { id: new Id('manager-1'), managesOrganisation: true };

const name = (raw: string) => {
  const made = HostPageName.from(raw);
  if (made.isFailure()) throw new Error(`${raw} is not a name`);
  return made.data;
};

const opened = (owner: HostPageOwner = { kind: 'account', id: 'host-1' }, by = host) => {
  const page = HostPage.openFor({ owner, name: name('casa-azul'), by, ...FREE });
  if (page.isFailure()) throw new Error('the page did not open');
  page.data.pullDomainEvents();
  return page.data;
};

const FREE = { nameTaken: false, ownerHasPage: false };

const listing = (id: string, overrides: Partial<ShowableListing> = {}): ShowableListing => ({
  id,
  hostId: 'host-1',
  organisationId: null,
  status: ListingStatus.PUBLISHED,
  listed: true,
  unit: false,
  ...overrides,
});

describe('HostPageName', () => {
  it.each(['abc', 'casa-azul', 'gite-2', '123', 'a'.repeat(40), 'a-b-c'])('takes %s', raw => {
    expect(HostPageName.from(raw).isSuccess()).toBe(true);
  });

  it.each(['ab', 'a'.repeat(41), 'Casa', 'casa_azul', 'casa azul', '-casa', 'casa-', 'gîte', 'mine', '', 42, null])(
    'refuses %p as InvalidHostPageName',
    raw => {
      const made = HostPageName.from(raw);
      expect(made.isFailure() && made.error.type).toBe('InvalidHostPageName');
    },
  );
});

describe('HostPage', () => {
  it('opens an account’s own page, generates its id and records that it was opened, nothing picked yet', () => {
    const page = HostPage.openFor({
      owner: { kind: 'account', id: 'host-1' },
      name: name('casa-azul'),
      by: host,
      ...FREE,
    });

    expect(page.isSuccess()).toBe(true);
    if (!page.isSuccess()) return;
    expect(page.data._id.value).toEqual(expect.any(String));
    expect(page.data.toSnapshot()).toMatchObject({
      ownerKind: 'account',
      ownerId: 'host-1',
      name: 'casa-azul',
      picked: null,
    });
    expect(page.data.pullDomainEvents().map(event => event.name)).toEqual(['HostPageOpenedEvent']);
  });

  it('opens an organisation’s page for its owner or a manager, and refuses anyone else as NotAllowedForOrganisation', () => {
    const owner = { kind: 'organisation' as const, id: 'org-1' };
    expect(HostPage.openFor({ owner, name: name('casa-azul'), by: manager, ...FREE }).isSuccess()).toBe(true);

    const refused = HostPage.openFor({ owner, name: name('casa-azul'), by: stranger, ...FREE });
    expect(refused.isFailure() && refused.error.type).toBe('NotAllowedForOrganisation');
  });

  it('refuses to open another account’s page', () => {
    const refused = HostPage.openFor({
      owner: { kind: 'account', id: 'host-1' },
      name: name('casa-azul'),
      by: stranger,
      ...FREE,
    });
    expect(refused.isFailure() && refused.error.type).toBe('NotYourHostPage');
  });

  it('renames the page and records it; the same name changes nothing; a stranger is refused', () => {
    const page = opened();

    expect(page.rename(host, name('casa-azul'), FREE).isSuccess()).toBe(true);
    expect(page.pullDomainEvents()).toEqual([]);

    expect(page.rename(host, name('maison-bleue'), FREE).isSuccess()).toBe(true);
    expect(page.name.value).toBe('maison-bleue');
    expect(page.pullDomainEvents().map(event => event.name)).toEqual(['HostPageRenamedEvent']);

    const refused = page.rename(stranger, name('autre'), FREE);
    expect(refused.isFailure() && refused.error.type).toBe('NotYourHostPage');
    expect(page.name.value).toBe('maison-bleue');
  });

  it('refuses an owner who has a page already, then a name taken, and a taken name for a rename, never to a stranger', () => {
    const owner = { kind: 'account' as const, id: 'host-1' };
    const twice = HostPage.openFor({ owner, name: name('casa-azul'), by: host, nameTaken: true, ownerHasPage: true });
    expect(twice.isFailure() && twice.error.type).toBe('OwnerAlreadyHasHostPage');
    const taken = HostPage.openFor({ owner, name: name('casa-azul'), by: host, nameTaken: true, ownerHasPage: false });
    expect(taken.isFailure() && taken.error.type).toBe('HostPageNameTaken');
    const notTheirs = HostPage.openFor({
      owner,
      name: name('casa-azul'),
      by: stranger,
      nameTaken: true,
      ownerHasPage: true,
    });
    expect(notTheirs.isFailure() && notTheirs.error.type).toBe('NotYourHostPage');

    const page = opened();
    const renamed = page.rename(host, name('maison'), { nameTaken: true });
    expect(renamed.isFailure() && renamed.error.type).toBe('HostPageNameTaken');
    const byStranger = page.rename(stranger, name('maison'), { nameTaken: true });
    expect(byStranger.isFailure() && byStranger.error.type).toBe('NotYourHostPage');
    expect(page.name.value).toBe('casa-azul');
  });

  it('lets a manager of the organisation rename its page', () => {
    const page = opened({ kind: 'organisation', id: 'org-1' }, manager);
    expect(page.rename(manager, name('agence'), FREE).isSuccess()).toBe(true);
    expect(page.rename(stranger, name('autre'), FREE).isFailure()).toBe(true);
  });

  it('picks the owner’s listings in the order given, once each, whatever their state, and records it', () => {
    const page = opened();
    const listings = [
      { id: 'a', hostId: 'host-1', organisationId: null },
      { id: 'b', hostId: 'host-1', organisationId: null },
    ];

    expect(page.pick(host, ['b', 'a', 'b'], listings).isSuccess()).toBe(true);

    expect(page.toSnapshot().picked).toEqual(['b', 'a']);
    expect(page.pullDomainEvents().map(event => event.name)).toEqual(['HostPageListingsPickedEvent']);
  });

  it('refuses a listing that is not the owner’s, one moved into an organisation, and one that is not there, picking nothing', () => {
    const page = opened();
    const listings = [
      { id: 'mine', hostId: 'host-1', organisationId: null },
      { id: 'theirs', hostId: 'host-2', organisationId: null },
      { id: 'moved', hostId: 'host-1', organisationId: 'org-1' },
    ];

    for (const id of ['theirs', 'moved', 'nowhere']) {
      const refused = page.pick(host, ['mine', id], listings);
      expect(refused.isFailure() && refused.error.type).toBe('ListingNotTheOwners');
    }
    expect(page.toSnapshot().picked).toBeNull();
    expect(page.pullDomainEvents()).toEqual([]);
  });

  it('takes an organisation’s listings for its page, whoever hosts them', () => {
    const page = opened({ kind: 'organisation', id: 'org-1' }, manager);
    expect(page.pick(manager, ['x'], [{ id: 'x', hostId: 'host-9', organisationId: 'org-1' }]).isSuccess()).toBe(true);
    const refused = page.pick(manager, ['y'], [{ id: 'y', hostId: 'manager-1', organisationId: null }]);
    expect(refused.isFailure() && refused.error.type).toBe('ListingNotTheOwners');
  });

  it('refuses a stranger’s pick', () => {
    const refused = opened().pick(stranger, [], []);
    expect(refused.isFailure() && refused.error.type).toBe('NotYourHostPage');
  });

  it('is rebuilt from storage without recording anything, and refuses corrupted storage by throwing', () => {
    const page = HostPage.fromSnapshot({
      id: 'page-1',
      ownerKind: 'organisation',
      ownerId: 'org-1',
      name: 'casa-azul',
      picked: ['a'],
      version: 2,
    });
    expect(page.version).toBe(2);
    expect(page.pullDomainEvents()).toEqual([]);
    expect(page.toSnapshot()).toEqual({
      id: 'page-1',
      ownerKind: 'organisation',
      ownerId: 'org-1',
      name: 'casa-azul',
      picked: ['a'],
      version: 2,
    });
    expect(() =>
      HostPage.fromSnapshot({ id: 'p', ownerKind: 'account', ownerId: 'h', name: 'No', picked: null, version: 1 }),
    ).toThrow();
    expect(() =>
      HostPage.fromSnapshot({
        id: 'p',
        ownerKind: 'account',
        ownerId: 'h',
        name: 'abc',
        picked: ['a', 'a'],
        version: 1,
      }),
    ).toThrow();
  });
});

describe('listingsShownOn', () => {
  const account = { kind: 'account' as const, id: 'host-1' };

  it('shows, until the owner picks, their published listings that are listed, in the order given, homes only', () => {
    const listings = [
      listing('a'),
      listing('draft', { status: ListingStatus.DRAFT }),
      listing('unlisted', { listed: false }),
      listing('unit', { unit: true }),
      listing('other', { hostId: 'host-2' }),
      listing('in-org', { organisationId: 'org-1' }),
      listing('b'),
    ];

    expect(listingsShownOn({ owner: account, picked: null }, listings).map(each => each.id)).toEqual(['a', 'b']);
  });

  it('shows the picked ones in the order picked, an unlisted one included, and leaves out at the read one unpublished or moved', () => {
    const listings = [
      listing('a'),
      listing('unlisted', { listed: false }),
      listing('suspended', { status: ListingStatus.SUSPENDED }),
      listing('archived', { status: ListingStatus.ARCHIVED }),
      listing('moved', { organisationId: 'org-1' }),
      listing('b'),
    ];
    const picked = ['b', 'suspended', 'unlisted', 'moved', 'archived', 'gone', 'a'];

    expect(listingsShownOn({ owner: account, picked }, listings).map(each => each.id)).toEqual(['b', 'unlisted', 'a']);
  });

  it('shows a picked listing again once it is published again under the same owner', () => {
    const picked = ['a'];
    expect(listingsShownOn({ owner: account, picked }, [listing('a', { status: ListingStatus.SUSPENDED })])).toEqual(
      [],
    );
    expect(listingsShownOn({ owner: account, picked }, [listing('a')]).map(each => each.id)).toEqual(['a']);
  });

  it('shows nothing when the owner picked nothing', () => {
    expect(listingsShownOn({ owner: account, picked: [] }, [listing('a')])).toEqual([]);
  });
});
