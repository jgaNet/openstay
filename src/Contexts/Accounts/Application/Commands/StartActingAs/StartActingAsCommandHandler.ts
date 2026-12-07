import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { actingAdministratorOf } from '@Contexts/Accounts/Application/ActingAdministrator';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IActingSessions } from '@Contexts/Accounts/Application/Ports/IActingSessions';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { ActingSession } from '@Contexts/Accounts/Domain/ActingSession/ActingSession';

import { StartActingAsCommandEvent } from './StartActingAsCommandEvent';

/**
 * What starting answers: the session, the account it acts as and until when; with what the transport needs to issue the session's
 * token, the account's session epoch and the administrator. The token itself is issued by the transport, never kept here.
 */
export interface StartedActing {
  id: string;
  accountId: string;
  administratorId: string;
  endsAt: string;
  sessionEpoch: number;
}

/**
 * An administrator starts acting as an account (ADR 124). Only an administrator, whom Accounts decides from ADMIN_EMAILS (or a
 * context in the administrators' role), may: the guard refuses anyone else at once (NotAllowed). An account that does not exist, or is
 * closed, is not found. The session decides the rest from what is read here: the administrator's own two-factor authentication,
 * the reason, whether the account is an administrator's, and whether the administrator acts already.
 */
export class StartActingAsCommandHandler extends CommandHandler<StartActingAsCommandEvent> {
  constructor(
    private readonly sessions: IActingSessions,
    private readonly accounts: IAccounts,
    private readonly queries: IAccountQueries,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: StartActingAsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const administrator = actingAdministratorOf(context);
    if (!administrator) return Result.fail(new NotAllowedException('Accounts', 'Authentication required'));
    if (context.auth.role === Role.ADMIN || (await this.queries.isAdministrator(administrator))) return Result.ok();
    return Result.fail(new NotAllowedException('Accounts', 'Only an administrator acts as an account'));
  }

  async execute({ payload }: StartActingAsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const administratorId = actingAdministratorOf(context)!;
    const now = this.clock();

    const account = await this.accounts.findById(payload.accountId);
    if (!account || account.isClosed) {
      return Result.fail(new NotFoundException('Accounts', 'Account not found', { accountId: payload.accountId }));
    }
    const administrator = await this.accounts.findById(administratorId);

    const started = ActingSession.startActing({
      administratorId: new Id(administratorId),
      accountId: new Id(payload.accountId),
      reason: payload.reason,
      at: now,
      guards: {
        administratorHasTwoFactor: administrator?.twoFactorEnabled ?? false,
        accountIsAdministrator: await this.queries.isAdministrator(payload.accountId),
        alreadyActing: (await this.sessions.findOpenOf(administratorId, now)) !== null,
      },
    });
    if (started.isFailure()) return started;
    const session = started.data;

    const saved = await this.sessions.save(session);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(session, context);
    const answer: StartedActing = {
      id: session._id.value,
      accountId: payload.accountId,
      administratorId,
      endsAt: session.endsAt.toISOString(),
      sessionEpoch: account.sessionEpoch,
    };
    return Result.ok(answer);
  }
}
