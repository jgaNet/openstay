import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { AgentAccess } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccess';
import { IAgentAccesses } from '@Contexts/Accounts/Application/Ports/IAgentAccesses';

import { ConsentAgentAccessCommandEvent } from './ConsentAgentAccessCommandEvent';

/** What a consent answers: the access the pair acts under. */
export interface ConsentedAgentAccess {
  id: string;
}

/**
 * The person consents to a client (ADR 138): the first time, the access is granted; while it stands, the consent is noted as a
 * call; once the person revoked it, the consent grants it anew, the one way a revocation is lifted. An agent's own calls go
 * through `UseAgentAccess`, which never lifts one. The result is `{ id }`.
 */
export class ConsentAgentAccessCommandHandler extends CommandHandler<ConsentAgentAccessCommandEvent> {
  constructor(
    private readonly accesses: IAgentAccesses,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ConsentAgentAccessCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const call = { clientId: payload.clientId, clientName: payload.clientName, scopes: payload.scopes };
    const at = this.clock();

    let access = await this.accesses.findByPair(by.data.value, payload.clientId);
    if (access) {
      const consented = access.stands ? access.noteCall({ call, at }) : access.consent({ call, at });
      if (consented.isFailure()) return consented;
    } else {
      const opened = AgentAccess.open({ accountId: by.data, call, at });
      if (opened.isFailure()) return opened;
      access = opened.data;
    }

    const saved = await this.accesses.save(access);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(access, context);
    return Result.ok<ConsentedAgentAccess>({ id: access._id.value });
  }
}
