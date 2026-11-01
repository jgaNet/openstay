import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { AddMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/AddMember/AddMemberCommandEvent';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';
import { parseMemberEmail } from '@Contexts/Accounts/Domain/Organisation/MemberEmail';
import { parseOrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationPermission';

/**
 * The owner of an organisation brings in the account with this email as a manager or a viewer; a member already in it gets the
 * new permission. An organisation its caller neither owns nor belongs to is not found; a member who is not its owner is refused
 * by the domain, and so is an email no account has (ADR 28).
 */
export class AddMemberCommandHandler extends CommandHandler<AddMemberCommandEvent> {
  constructor(
    private organisations: IOrganisations,
    private accounts: IAccounts,
  ) {
    super();
  }

  async execute({ payload }: AddMemberCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const organisation = await this.organisations.load(payload.organisationId);
    if (!organisation || (organisation.ownerId !== who && organisation.permissionOf(who) === null)) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found'));
    }

    const email = parseMemberEmail(payload.email);
    if (email.isFailure()) return email;

    const permission = parseOrganisationPermission(payload.role);
    if (permission.isFailure()) return permission;

    const account = await this.accounts.findByEmail(email.data);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'No account has this email'));

    const added = organisation.addMember({ actorId: who, accountId: account._id.value, permission: permission.data });
    if (added.isFailure()) return added;

    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(organisation, context);

    return Result.ok();
  }
}
