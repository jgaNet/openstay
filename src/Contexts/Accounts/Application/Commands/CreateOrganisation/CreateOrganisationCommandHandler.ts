import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { NotAHost } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';
import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { OrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationName';
import { IOrganisationRepository } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationRepository';
import { IOrganisationHosts } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationHosts';
import { CreateOrganisationCommandEvent } from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandEvent';

/**
 * A signed-in account that is a host creates an organisation, and is its owner. The name is checked, then the
 * organisation is saved with its creation recorded in the same transaction. Answers the new organisation's id.
 */
export class CreateOrganisationCommandHandler extends CommandHandler<CreateOrganisationCommandEvent> {
  constructor(
    private readonly organisations: IOrganisationRepository,
    private readonly hosts: IOrganisationHosts,
  ) {
    super();
  }

  async execute(event: CreateOrganisationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;

    const ownerId = caller.data.value;
    if (!(await this.hosts.isHost(ownerId))) return Result.fail(new NotAHost());

    const name = OrganisationName.from(event.payload.name);
    if (name.isFailure()) return name;

    const organisation = Organisation.register({ ownerId, name: name.data });
    const saved = await this.organisations.save(organisation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(organisation, context);
    return Result.ok({ id: organisation._id.value });
  }
}
