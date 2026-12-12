import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { HostPage, HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { HostPageName } from '@Contexts/Listings/Domain/HostPage/HostPageName';
import { InMemoryHostPages } from '@Contexts/Listings/Infrastructure/InMemoryHostPages';

import { RenameHostPageCommandEvent } from './RenameHostPageCommandEvent';
import { RenameHostPageCommandHandler } from './RenameHostPageCommandHandler';

const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

const collaborators = {
  permissionIn: async (accountId: string) => (accountId === 'manager-1' ? 'manager' : null),
} as never;

async function withPage(pages: InMemoryHostPages, owner: HostPageOwner, name: string, by: string) {
  const page = HostPage.openFor({
    owner,
    name: HostPageName.from(name).data as HostPageName,
    by: { id: new Id(by), managesOrganisation: owner.kind === 'organisation' },
    nameTaken: false,
    ownerHasPage: false,
  }).data as HostPage;
  await pages.save(page);
  return page._id.value;
}

const refusal = (result: IResult<unknown>) => (result.isFailure() ? result.error.type : 'none');

describe('RenameHostPageCommandHandler (the direct-channel storm)', () => {
  it('renames the page, and its old name is free at once', async () => {
    const pages = new InMemoryHostPages();
    const id = await withPage(pages, { kind: 'account', id: 'host-1' }, 'casa-azul', 'host-1');
    const handler = new RenameHostPageCommandHandler(pages, collaborators);

    const renamed = await handler.execute(
      RenameHostPageCommandEvent.set({ pageId: id, name: 'maison-bleue' }),
      context('host-1'),
    );

    expect(renamed.isSuccess()).toBe(true);
    expect((await pages.findById(id))?.name.value).toBe('maison-bleue');
    expect(await pages.isNameTaken('casa-azul')).toBe(false);
  });

  it('lets a manager rename the organisation’s page', async () => {
    const pages = new InMemoryHostPages();
    const id = await withPage(pages, { kind: 'organisation', id: 'org-1' }, 'agence', 'manager-1');
    const handler = new RenameHostPageCommandHandler(pages, collaborators);

    expect(
      (
        await handler.execute(RenameHostPageCommandEvent.set({ pageId: id, name: 'agence-2' }), context('manager-1'))
      ).isSuccess(),
    ).toBe(true);
  });

  it('refuses InvalidHostPageName, HostPageNameTaken, NotYourHostPage and a page that is not there', async () => {
    const pages = new InMemoryHostPages();
    const id = await withPage(pages, { kind: 'account', id: 'host-1' }, 'casa-azul', 'host-1');
    await withPage(pages, { kind: 'account', id: 'host-2' }, 'maison-bleue', 'host-2');
    const handler = new RenameHostPageCommandHandler(pages, collaborators);
    const rename = (pageId: string, name: string, by: string) =>
      handler.execute(RenameHostPageCommandEvent.set({ pageId, name }), context(by));

    expect(refusal(await rename(id, 'Casa', 'host-1'))).toBe('InvalidHostPageName');
    expect(refusal(await rename(id, 'maison-bleue', 'host-1'))).toBe('HostPageNameTaken');
    expect(refusal(await rename(id, 'autre-nom', 'host-2'))).toBe('NotYourHostPage');
    expect(refusal(await rename(id, 'maison-bleue', 'host-2'))).toBe('NotYourHostPage');
    expect(refusal(await rename('nowhere', 'autre-nom', 'host-1'))).toBe('NotFound');
    expect((await pages.findById(id))?.name.value).toBe('casa-azul');
  });
});
