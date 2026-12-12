import { ExecutionContext } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { InMemoryHostPages } from '@Contexts/Listings/Infrastructure/InMemoryHostPages';
import { OrganisationPermission } from '@Contexts/Listings/Application/Ports/ICollaborators';

import { OpenHostPageCommandEvent } from './OpenHostPageCommandEvent';
import { OpenHostPageCommandHandler } from './OpenHostPageCommandHandler';

const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

const permissions: Record<string, OrganisationPermission> = {
  'owner-1@org-1': 'owner',
  'manager-1@org-1': 'manager',
  'viewer-1@org-1': 'viewer',
};
const collaborators = {
  permissionIn: async (accountId: string, organisationId: string) =>
    permissions[`${accountId}@${organisationId}`] ?? null,
} as never;

function handler() {
  const pages = new InMemoryHostPages();
  return { pages, instance: new OpenHostPageCommandHandler(pages, collaborators) };
}

const open = (instance: OpenHostPageCommandHandler, by: string | undefined, name: unknown, organisationId?: string) =>
  instance.execute(
    OpenHostPageCommandEvent.set({ name: name as string, ...(organisationId ? { organisationId } : {}) }),
    context(by),
  );

const refusal = (result: IResult<unknown>) => (result.isFailure() ? result.error.type : 'none');

describe('OpenHostPageCommandHandler (the direct-channel storm)', () => {
  it('opens the caller’s own page and answers its id', async () => {
    const { instance, pages } = handler();
    const result = await open(instance, 'host-1', 'casa-azul');

    expect(result.isSuccess()).toBe(true);
    const { id } = result.data as { id: string };
    expect(pages.pages.get(id)?.toSnapshot()).toMatchObject({
      ownerKind: 'account',
      ownerId: 'host-1',
      name: 'casa-azul',
    });
  });

  it('opens an organisation’s page for its owner and for a manager', async () => {
    const first = handler();
    expect((await open(first.instance, 'owner-1', 'agence-1', 'org-1')).isSuccess()).toBe(true);
    const second = handler();
    expect((await open(second.instance, 'manager-1', 'agence-1', 'org-1')).isSuccess()).toBe(true);
  });

  it('refuses a name that is not one as InvalidHostPageName, from the string the body sent', async () => {
    const { instance, pages } = handler();
    expect(refusal(await open(instance, 'host-1', 'Casa Azul'))).toBe('InvalidHostPageName');
    expect(refusal(await open(instance, 'host-1', 'ab'))).toBe('InvalidHostPageName');
    expect(pages.pages.size).toBe(0);
  });

  it('refuses a name another page has as HostPageNameTaken', async () => {
    const { instance } = handler();
    await open(instance, 'host-1', 'casa-azul');
    expect(refusal(await open(instance, 'host-2', 'casa-azul'))).toBe('HostPageNameTaken');
  });

  it('refuses a second page for the same owner as OwnerAlreadyHasHostPage', async () => {
    const { instance } = handler();
    await open(instance, 'host-1', 'casa-azul');
    expect(refusal(await open(instance, 'host-1', 'maison-bleue'))).toBe('OwnerAlreadyHasHostPage');
    await open(instance, 'owner-1', 'agence-1', 'org-1');
    expect(refusal(await open(instance, 'manager-1', 'agence-2', 'org-1'))).toBe('OwnerAlreadyHasHostPage');
  });

  it('refuses a viewer or a stranger to the organisation as NotAllowedForOrganisation', async () => {
    const { instance, pages } = handler();
    expect(refusal(await open(instance, 'viewer-1', 'agence-1', 'org-1'))).toBe('NotAllowedForOrganisation');
    expect(refusal(await open(instance, 'host-1', 'agence-1', 'org-1'))).toBe('NotAllowedForOrganisation');
    expect(pages.pages.size).toBe(0);
  });

  it('refuses a caller nobody signed in', async () => {
    const { instance } = handler();
    expect((await open(instance, undefined, 'casa-azul')).isFailure()).toBe(true);
  });
});
