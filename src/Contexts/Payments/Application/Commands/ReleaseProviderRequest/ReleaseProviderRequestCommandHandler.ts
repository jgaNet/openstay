import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { IProviderRequestRepository } from '@Contexts/Payments/Domain/ProviderRequest/Ports/IProviderRequestRepository';

import { ReleaseProviderRequestCommandEvent } from './ReleaseProviderRequestCommandEvent';

/**
 * An administrator releases a request to the provider held with no certain answer (ADR 206), once they saw at the provider that it
 * did nothing: the next sweep or the next try sends it again under its key. A request that is not held is refused
 * (ProviderRequestNotHeld): it is still asked under its key, or it has its answer.
 */
export class ReleaseProviderRequestCommandHandler extends CommandHandler<ReleaseProviderRequestCommandEvent> {
  constructor(
    private readonly requests: IProviderRequestRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: ReleaseProviderRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(
        new NotAllowedException('Payments', 'Only an administrator releases a request to the provider'),
      );
    }
    return Result.ok();
  }

  async execute({ payload }: ReleaseProviderRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const request = await this.requests.findByKey(payload.key);
    if (!request) return Result.fail(new NotFoundException('Payments', 'No request to the provider under this key'));

    const released = request.releaseHeld({ adminId: by.data.value, at: this.clock() });
    if (released.isFailure()) return released;

    const saved = await this.requests.save(request);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(request, context);
    return Result.ok({ key: payload.key, released: true });
  }
}
