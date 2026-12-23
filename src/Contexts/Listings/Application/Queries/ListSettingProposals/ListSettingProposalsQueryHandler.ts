import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ISettingProposalQueries } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalQueries';
import { SettingProposalView } from '@Contexts/Listings/Domain/SettingProposal/SettingProposalReadModels';
import { digestOfSettingProposal } from '@Contexts/Listings/Domain/SettingProposal/SettingProposalDigest';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';

export type ListSettingProposalsQuery = Record<string, never>;

/** A waiting proposal as the queue answers it: with the digest an approval of its decision binds (ADR 117). */
export type SettingProposalToDecide = SettingProposalView & { digest: string };

/**
 * The queue of proposed settings (ADR 124): every proposal waiting for an administrator, the oldest first, with the listings that
 * propose it. Only an administrator reads it.
 */
export class ListSettingProposalsQueryHandler extends QueryHandler<
  ISettingProposalQueries,
  ListSettingProposalsQuery,
  IResult<SettingProposalToDecide[]>
> {
  constructor(
    queries: ISettingProposalQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator reads the proposed settings'));
    }
    return Result.ok();
  }

  async execute(_: ListSettingProposalsQuery, _context: ExecutionContext): Promise<IResult<SettingProposalToDecide[]>> {
    const waiting = await this.queries.waiting();
    return Result.ok(
      waiting.map(each => ({ ...each, digest: digestOfSettingProposal({ id: each.id, decided: null }) })),
    );
  }
}
