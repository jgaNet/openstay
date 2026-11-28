import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';

import { RemoveMemberCommandEvent } from './RemoveMemberCommandEvent';

/** Removes a member from the organisation, for its owner alone: the organisation decides whether the caller may and whether the account is a member. */
export class RemoveMemberCommandHandler extends CommandHandler<RemoveMemberCommandEvent> {
  constructor(private readonly organisations: IOrganisations) {
    super();
  }

  async execute({ payload }: RemoveMemberCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const organisation = await this.organisations.findById(payload.organisationId);
    if (!organisation) return Result.fail(new NotFoundException('Accounts', 'Organisation not found'));

    const removed = organisation.removeMember({ by: by.data, accountId: new Id(payload.accountId) });
    if (removed.isFailure()) return removed;

    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(organisation, context);
    return Result.ok();
  }
}
