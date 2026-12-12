import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { HostPage, HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { HostPageName } from '@Contexts/Listings/Domain/HostPage/HostPageName';
import { InMemoryHostPages } from '@Contexts/Listings/Infrastructure/InMemoryHostPages';

import { PickHostPageListingsCommandEvent } from './PickHostPageListingsCommandEvent';
import { PickHostPageListingsCommandHandler } from './PickHostPageListingsCommandHandler';

const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

const collaborators = {
  permissionIn: async (accountId: string) => (accountId === 'manager-1' ? 'manager' : null),
} as never;

/** The listings, as their aggregates answer whose they are: a draft is as pickable as a published one. */
const LISTINGS: Record<string, { hostId: string; organisationId: string | null }> = {
  'mine-published': { hostId: 'host-1', organisationId: null },
  'mine-draft': { hostId: 'host-1', organisationId: null },
  theirs: { hostId: 'host-2', organisationId: null },
  'in-org': { hostId: 'host-1', organisationId: 'org-1' },
};
const listings = {
  findById: async (id: string) => {
    const found = LISTINGS[id];
    return found
      ? { hostId: new Id(found.hostId), organisationId: found.organisationId ? new Id(found.organisationId) : null }
      : null;
  },
} as never;

async function withPage(pages: InMemoryHostPages, owner: HostPageOwner, by: string) {
  const page = HostPage.openFor({
    owner,
    name: HostPageName.from(`page-${owner.id}`).data as HostPageName,
    by: { id: new Id(by), managesOrganisation: owner.kind === 'organisation' },
    nameTaken: false,
    ownerHasPage: false,
  }).data as HostPage;
  await pages.save(page);
  return page._id.value;
}

const refusal = (result: IResult<unknown>) => (result.isFailure() ? result.error.type : 'none');

describe('PickHostPageListingsCommandHandler (the direct-channel storm)', () => {
  it('picks the owner’s listings in the order given, whatever their state', async () => {
    const pages = new InMemoryHostPages();
    const id = await withPage(pages, { kind: 'account', id: 'host-1' }, 'host-1');
    const handler = new PickHostPageListingsCommandHandler(pages, listings, collaborators);

    const picked = await handler.execute(
      PickHostPageListingsCommandEvent.set({ pageId: id, listingIds: ['mine-draft', 'mine-published'] }),
      context('host-1'),
    );

    expect(picked.isSuccess()).toBe(true);
    expect((await pages.findById(id))?.toSnapshot().picked).toEqual(['mine-draft', 'mine-published']);
  });

  it('refuses ListingNotTheOwners for another host’s listing, one moved into an organisation, or one not there', async () => {
    const pages = new InMemoryHostPages();
    const id = await withPage(pages, { kind: 'account', id: 'host-1' }, 'host-1');
    const handler = new PickHostPageListingsCommandHandler(pages, listings, collaborators);

    for (const other of ['theirs', 'in-org', 'nowhere']) {
      const result = await handler.execute(
        PickHostPageListingsCommandEvent.set({ pageId: id, listingIds: ['mine-published', other] }),
        context('host-1'),
      );
      expect(refusal(result)).toBe('ListingNotTheOwners');
    }
    expect((await pages.findById(id))?.toSnapshot().picked).toBeNull();
  });

  it('takes the organisation’s listings for its page, from a manager, and refuses a stranger as NotYourHostPage', async () => {
    const pages = new InMemoryHostPages();
    const id = await withPage(pages, { kind: 'organisation', id: 'org-1' }, 'manager-1');
    const handler = new PickHostPageListingsCommandHandler(pages, listings, collaborators);
    const pick = (by: string, listingIds: string[]) =>
      handler.execute(PickHostPageListingsCommandEvent.set({ pageId: id, listingIds }), context(by));

    expect((await pick('manager-1', ['in-org'])).isSuccess()).toBe(true);
    expect(refusal(await pick('manager-1', ['mine-published']))).toBe('ListingNotTheOwners');
    expect(refusal(await pick('host-2', ['in-org']))).toBe('NotYourHostPage');
    expect(refusal(await pick('manager-1', []).then(() => pick('host-1', ['in-org'])))).toBe('NotYourHostPage');
  });

  it('refuses a page that is not there', async () => {
    const handler = new PickHostPageListingsCommandHandler(new InMemoryHostPages(), listings, collaborators);
    const result = await handler.execute(
      PickHostPageListingsCommandEvent.set({ pageId: 'nowhere', listingIds: [] }),
      context('host-1'),
    );
    expect(refusal(result)).toBe('NotFound');
  });
});
