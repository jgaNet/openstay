import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { Clock } from '@SharedKernel/Application/Clock';

import { IAgentAccesses } from '@Contexts/Accounts/Application/Ports/IAgentAccesses';

import { RevokeAgentAccessCommandEvent } from './RevokeAgentAccessCommandEvent';

/**
 * Revokes an access of the signed-in account (ADR 104): the aggregate refuses anyone else's and one revoked already. The fact
 * it records is what refuses the client from then on; a policy on it asks the provider to forget the grant, best effort.
 */
export class RevokeAgentAccessCommandHandler extends CommandHandler<RevokeAgentAccessCommandEvent> {
  constructor(
    private readonly accesses: IAgentAccesses,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RevokeAgentAccessCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const access = await this.accesses.findById(payload.accessId);
    if (!access) {
      return Result.fail(new NotFoundException('Accounts', 'No such agent access', { accessId: payload.accessId }));
    }

    const revoked = access.revoke({ by: by.data, at: this.clock() });
    if (revoked.isFailure()) return revoked;

    const saved = await this.accesses.save(access);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(access, context);
    return Result.ok();
  }
}
