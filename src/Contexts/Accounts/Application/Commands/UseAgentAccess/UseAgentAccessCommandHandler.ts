import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { AgentAccess } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccess';
import { IAgentAccesses } from '@Contexts/Accounts/Application/Ports/IAgentAccesses';

import { UseAgentAccessCommandEvent } from './UseAgentAccessCommandEvent';

/** What a use answers: the access the pair acts under. */
export interface UsedAgentAccess {
  id: string;
}

/**
 * A client acts for the signed-in account (ADR 104): the first time, the access is granted; every later time it is noted, with
 * the widest scopes seen; once the account revoked it, the aggregate refuses (AccessRevoked), and the transport that asked
 * refuses the call before anything of it is published. The result is `{ id }`.
 */
export class UseAgentAccessCommandHandler extends CommandHandler<UseAgentAccessCommandEvent> {
  constructor(
    private readonly accesses: IAgentAccesses,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: UseAgentAccessCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const call = { clientId: payload.clientId, clientName: payload.clientName, scopes: payload.scopes };
    const at = this.clock();

    let access = await this.accesses.findByPair(by.data.value, payload.clientId);
    if (access) {
      const noted = access.noteCall({ call, at });
      if (noted.isFailure()) return noted;
    } else {
      const opened = AgentAccess.open({ accountId: by.data, call, at });
      if (opened.isFailure()) return opened;
      access = opened.data;
    }

    const saved = await this.accesses.save(access);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(access, context);
    return Result.ok<UsedAgentAccess>({ id: access._id.value });
  }
}
