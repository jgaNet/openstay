import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { CreateOrganisationCommandEvent } from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandEvent';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';
import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';

/** A signed-in host creates an organisation under a name, and is its owner; the outcome is the new organisation's id. */
export class CreateOrganisationCommandHandler extends CommandHandler<CreateOrganisationCommandEvent> {
  constructor(private organisations: IOrganisations) {
    super();
  }

  async execute({ payload }: CreateOrganisationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;

    const organisation = Organisation.register({ name: payload.name, ownerId: caller.data.value });
    if (organisation.isFailure()) return organisation;

    const saved = await this.organisations.save(organisation.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(organisation.data, context);

    return Result.ok({ id: organisation.data._id.value });
  }
}
