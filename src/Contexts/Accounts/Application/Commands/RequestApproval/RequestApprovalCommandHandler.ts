import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { Approval } from '@Contexts/Accounts/Domain/Approval/Approval';
import { InvalidApprovalExpiry } from '@Contexts/Accounts/Domain/Approval/ApprovalExceptions';
import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';

import { RequestApprovalCommandEvent } from './RequestApprovalCommandEvent';

/** What a request answers: the approval's id, the page of Akoste's where the person grants it, when it expires, and where it stands. */
export interface RequestedApproval {
  id: string;
  approveUrl: string;
  expiresAt: string;
  status: 'pending';
}

/** Where the person grants an approval: the front end's page for it, given its id. */
export type ApprovalPage = (approvalId: string) => string;

/**
 * Asks the signed-in account for an approval (ADR 100): whoever prepares the intention asks (an agent, through the transport),
 * and the person grants on Akoste's page, never here; the client that asks for the account (ADR 104) is kept on the approval, so
 * that the person reads who asked, and so are the operation's arguments, which it runs with once granted (ADR 119). The aggregate
 * refuses an intention expired already. The result is `{ id, approveUrl, expiresAt, status: "pending" }`, which the asker hands
 * the person.
 */
export class RequestApprovalCommandHandler extends CommandHandler<RequestApprovalCommandEvent> {
  constructor(
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
    private readonly page: ApprovalPage,
  ) {
    super();
  }

  async execute({ payload }: RequestApprovalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const expiresAt = new Date(payload.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) return Result.fail(new InvalidApprovalExpiry(payload.expiresAt));

    const requested = Approval.request({
      accountId: by.data,
      operation: payload.operation,
      intentionId: payload.intentionId,
      digest: payload.digest,
      arguments: payload.arguments ?? {},
      client: context.auth.clientId ? { id: context.auth.clientId, name: context.auth.clientName ?? null } : null,
      expiresAt,
      at: this.clock(),
    });
    if (requested.isFailure()) return requested;

    const saved = await this.approvals.save(requested.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(requested.data, context);
    const id = requested.data._id.value;
    return Result.ok<RequestedApproval>({
      id,
      approveUrl: this.page(id),
      // A day at the latest, as the approval decided (ADR 155).
      expiresAt: requested.data.toSnapshot().expiresAt,
      status: 'pending',
    });
  }
}
