import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { TermsVersionExists } from '@Contexts/Accounts/Domain/Terms/TermsExceptions';
import { ITermsVersions } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsVersions';
import { TermsVersion } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

import { PublishTermsCommandEvent } from './PublishTermsCommandEvent';

/**
 * An administrator publishes a version of the terms (request 98). Only an administrator may, and the guard refuses anyone else at once.
 * The aggregate refuses a malformed name or text; a version already published is refused, since a version never changes. The version
 * published last is the current one, by the order it is saved in.
 */
export class PublishTermsCommandHandler extends CommandHandler<PublishTermsCommandEvent> {
  constructor(
    private readonly terms: ITermsVersions,
    private readonly queries: IAccountQueries,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: PublishTermsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.queries.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Accounts', 'Only an administrator publishes the terms'));
    }
    return Result.ok();
  }

  async execute({ payload }: PublishTermsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const published = TermsVersion.publish({
      versionName: payload.version,
      text: payload.text,
      by: by.data.value,
      at: this.clock(),
    });
    if (published.isFailure()) return published;

    if (await this.terms.findByVersion(payload.version)) return Result.fail(new TermsVersionExists(payload.version));

    const saved = await this.terms.save(published.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(published.data, context);
    // The version is the thing published: its name is the id the request answers, and the audit entry's subject.
    return Result.ok({ id: payload.version });
  }
}
