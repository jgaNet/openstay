import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { RemoveMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/RemoveMember/RemoveMemberCommandEvent';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';

/**
 * The owner of an organisation removes one of its members: the member loses what it held at once. An organisation its caller
 * neither owns nor belongs to is not found; an account that is no member is refused by the domain (ADR 28).
 */
export class RemoveMemberCommandHandler extends CommandHandler<RemoveMemberCommandEvent> {
  constructor(private organisations: IOrganisations) {
    super();
  }

  async execute({ payload }: RemoveMemberCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const organisation = await this.organisations.load(payload.organisationId);
    if (!organisation || (organisation.ownerId !== who && organisation.permissionOf(who) === null)) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found'));
    }

    const removed = organisation.removeMember({ actorId: who, accountId: payload.accountId });
    if (removed.isFailure()) return removed;

    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(organisation, context);

    return Result.ok();
  }
}
