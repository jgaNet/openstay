import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HostPage, HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { HostPageName } from '@Contexts/Listings/Domain/HostPage/HostPageName';
import { IHostPageRepository } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { OpenHostPageCommandEvent } from './OpenHostPageCommandEvent';

/**
 * Opens a page (the direct-channel storm): the caller's own, or an organisation's, whose owner and managers may open it, as they
 * act on its listings — Accounts says who they are, through Collaborators, when the command runs (ADR 26, ADR 27). The name is
 * the domain's to accept; whether another page has it, and whether the owner already has one, are the collection's facts, asked
 * of the repository and decided on by the page, and held unique by the store. Answers the page's id.
 */
export class OpenHostPageCommandHandler extends CommandHandler<OpenHostPageCommandEvent> {
  constructor(
    private readonly pages: IHostPageRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: OpenHostPageCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const name = HostPageName.from(payload.name);
    if (name.isFailure()) return name;

    const organisationId = payload.organisationId === undefined ? null : new Id(payload.organisationId);
    const owner: HostPageOwner = organisationId
      ? { kind: 'organisation', id: organisationId.value }
      : { kind: 'account', id: by.data.value };

    const page = HostPage.openFor({
      owner,
      name: name.data,
      by: await callerOf(organisationId, by.data, this.collaborators),
      ownerHasPage: await this.pages.hasPage(owner),
      nameTaken: await this.pages.isNameTaken(name.data.value),
    });
    if (page.isFailure()) return page;

    const saved = await this.pages.save(page.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(page.data, context);
    return Result.ok({ id: page.data._id.value });
  }
}
