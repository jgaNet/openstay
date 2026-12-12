import { IResult, Result } from '@Architecture/Domain';

import { HostPage, HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { IHostPageRepository } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageRepository';

/** The pages in memory, for the specs: each saved as a copy at its version + 1, as the store keeps it. No version check. */
export class InMemoryHostPages implements IHostPageRepository {
  readonly pages = new Map<string, HostPage>();

  async findById(id: string): Promise<HostPage | null> {
    const page = this.pages.get(id);
    return page ? HostPage.fromSnapshot(page.toSnapshot()) : null;
  }

  async isNameTaken(name: string): Promise<boolean> {
    return [...this.pages.values()].some(page => page.name.value === name);
  }

  async hasPage(owner: HostPageOwner): Promise<boolean> {
    return [...this.pages.values()].some(page => page.owner.kind === owner.kind && page.owner.id === owner.id);
  }

  async save(page: HostPage): Promise<IResult<undefined>> {
    const s = page.toSnapshot();
    this.pages.set(s.id, HostPage.fromSnapshot({ ...s, version: s.version + 1 }));
    return Result.ok();
  }
}
