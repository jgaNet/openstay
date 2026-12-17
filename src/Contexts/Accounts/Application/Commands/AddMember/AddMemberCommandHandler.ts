import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Email } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { NoAccountWithEmail } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';
import { permissionOf } from '@Contexts/Accounts/Domain/Organisation/Permission';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';

import { AddMemberCommandEvent } from './AddMemberCommandEvent';

/**
 * Brings the account with the email into the organisation as a manager or a viewer, or changes the permission of a member
 * it already has. The caller must be the owner, which the organisation decides before the email is looked up, so that no one
 * else learns whether an address has an account (ADR 155); the role and the email are checked here first, and an email no
 * account has is refused.
 */
export class AddMemberCommandHandler extends CommandHandler<AddMemberCommandEvent> {
  constructor(
    private readonly organisations: IOrganisations,
    private readonly accounts: IAccountQueries,
  ) {
    super();
  }

  async execute({ payload }: AddMemberCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const permission = permissionOf(payload.role);
    if (permission.isFailure()) return permission;

    const email = Email.create(payload.email);
    if (email.isFailure()) return email;

    const organisation = await this.organisations.findById(payload.organisationId);
    if (!organisation) return Result.fail(new NotFoundException('Accounts', 'Organisation not found'));
    const owner = organisation.mayAddMembers(by.data);
    if (owner.isFailure()) return owner;

    const member = await this.accounts.findViewByEmail(email.data);
    if (!member) return Result.fail(new NoAccountWithEmail(payload.email));

    const added = organisation.addMember({
      by: by.data,
      accountId: new Id(member.id),
      permission: permission.data,
    });
    if (added.isFailure()) return added;

    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(organisation, context);
    return Result.ok();
  }
}
