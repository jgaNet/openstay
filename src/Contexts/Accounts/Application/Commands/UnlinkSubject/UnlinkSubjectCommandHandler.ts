import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { Clock } from '@SharedKernel/Application/Clock';

import { IAccountLinks } from '@Contexts/Accounts/Application/Ports/IAccountLinks';

import { UnlinkSubjectCommandEvent } from './UnlinkSubjectCommandEvent';

/** Removes a link of the signed-in account: the aggregate refuses anyone else's, and one removed already. */
export class UnlinkSubjectCommandHandler extends CommandHandler<UnlinkSubjectCommandEvent> {
  constructor(
    private readonly links: IAccountLinks,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: UnlinkSubjectCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const link = await this.links.findById(payload.linkId);
    if (!link) return Result.fail(new NotFoundException('Accounts', 'No such link', { linkId: payload.linkId }));

    const unlinked = link.unlink({ by: by.data, at: this.clock() });
    if (unlinked.isFailure()) return unlinked;

    const saved = await this.links.save(link);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(link, context);
    return Result.ok();
  }
}
