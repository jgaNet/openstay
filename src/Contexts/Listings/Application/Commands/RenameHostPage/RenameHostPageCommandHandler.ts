import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HostPageName } from '@Contexts/Listings/Domain/HostPage/HostPageName';
import { IHostPageRepository } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { RenameHostPageCommandEvent } from './RenameHostPageCommandEvent';

/**
 * Renames a page, when the caller is the account it is or manages its organisation (the direct-channel storm). The old name is free
 * at once, and nothing redirects from it; a name another page has is refused. The page's own name again changes nothing.
 */
export class RenameHostPageCommandHandler extends CommandHandler<RenameHostPageCommandEvent> {
  constructor(
    private readonly pages: IHostPageRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: RenameHostPageCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const name = HostPageName.create(payload.name);
    if (name.isFailure()) return name;

    const page = await this.pages.findById(payload.pageId);
    if (!page) return Result.fail(new NotFoundException('Listings', 'Page not found'));

    const renamed = page.rename(await callerOf(page.organisationId, by.data, this.collaborators), name.data, {
      nameTaken: !name.data.equals(page.name) && (await this.pages.isNameTaken(name.data.value)),
    });
    if (renamed.isFailure()) return renamed;

    const saved = await this.pages.save(page);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(page, context);
    return Result.ok();
  }
}
