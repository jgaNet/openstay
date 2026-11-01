import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationRepository } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationRepository';
import { RemoveMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/RemoveMember/RemoveMemberCommandEvent';

/**
 * The owner of an organisation removes a member: what the member had on its listings is lost at once, because every
 * permission is read when a command runs. Anyone who neither owns nor belongs to the organisation is told it does not
 * exist; a member who is not its owner is refused as not the owner.
 */
export class RemoveMemberCommandHandler extends CommandHandler<RemoveMemberCommandEvent> {
  constructor(private readonly organisations: IOrganisationRepository) {
    super();
  }

  async execute(event: RemoveMemberCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;

    const { organisationId, accountId } = event.payload;
    const organisation = await this.organisations.findById(new Id(organisationId));
    if (!organisation || !organisation.seenBy(caller.data.value)) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found', { id: organisationId }));
    }

    const removed = organisation.removeMember({ by: caller.data.value, accountId });
    if (removed.isFailure()) return removed;

    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(organisation, context);
    return Result.ok();
  }
}
