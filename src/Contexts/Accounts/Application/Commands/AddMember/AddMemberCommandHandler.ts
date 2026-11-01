import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationRepository } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationRepository';
import { permissionFrom } from '@Contexts/Accounts/Domain/Organisation/Permission';
import { NoAccountWithEmail } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';
import { memberEmail } from '@Contexts/Accounts/Application/Commands/AddMember/memberEmail';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';
import { AddMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/AddMember/AddMemberCommandEvent';

/**
 * The owner of an organisation brings an account in by its email, as a manager or a viewer. Anyone who neither owns nor
 * belongs to the organisation is told it does not exist; a member who is not its owner is refused as not the owner. The
 * account must exist, and the owner is no member. The organisation is saved at the version it was read at.
 */
export class AddMemberCommandHandler extends CommandHandler<AddMemberCommandEvent> {
  constructor(
    private readonly organisations: IOrganisationRepository,
    private readonly accounts: IAccountRepository,
  ) {
    super();
  }

  async execute(event: AddMemberCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;

    const { organisationId, email, permission } = event.payload;
    const chosen = permissionFrom(permission);
    if (chosen.isFailure()) return chosen;
    const validEmail = memberEmail(email);
    if (validEmail.isFailure()) return validEmail;

    const organisation = await this.organisations.findById(new Id(organisationId));
    if (!organisation || !organisation.seenBy(caller.data.value)) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found', { id: organisationId }));
    }

    const account = await this.accounts.findByEmail(validEmail.data);
    if (!account) return Result.fail(new NoAccountWithEmail());

    const added = organisation.addMember({
      by: caller.data.value,
      accountId: account.id.value,
      permission: chosen.data,
    });
    if (added.isFailure()) return added;

    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(organisation, context);
    return Result.ok();
  }
}
