import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { NotAHost } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';
import { OrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationName';
import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';

import { CreateOrganisationCommandEvent } from './CreateOrganisationCommandEvent';

/**
 * Creates an organisation for the host who asks: the caller must be signed in and hold the host role, and the name must
 * hold its rules. The owner is the caller. The operation's result is the new organisation's id, as `{ id }`.
 */
export class CreateOrganisationCommandHandler extends CommandHandler<CreateOrganisationCommandEvent> {
  constructor(
    private readonly organisations: IOrganisations,
    private readonly accounts: IAccountQueries,
  ) {
    super();
  }

  async execute({ payload }: CreateOrganisationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const caller = await this.accounts.findView(by.data.value);
    if (!caller?.roles.includes(AccountRole.HOST)) return Result.fail(new NotAHost());

    const name = OrganisationName.create(payload.name);
    if (name.isFailure()) return name;

    const organisation = Organisation.create({ ownerId: by.data, name: name.data });

    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(organisation, context);
    return Result.ok({ id: organisation._id.value });
  }
}
