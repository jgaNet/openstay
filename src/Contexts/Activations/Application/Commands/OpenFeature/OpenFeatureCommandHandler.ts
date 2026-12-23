import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { Role } from '@SharedKernel/Domain';
import { runOnApproval } from '@SharedKernel/Application/Approvals';

import { FeatureActivation } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivation';
import { UnknownFeature } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationExceptions';
import { IFeatureActivationRepository } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationRepository';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { IAdministrators } from '@Contexts/Activations/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Activations/Application/Ports/IApprovals';
import { activationDigestNow } from '@Contexts/Activations/Application/Commands/ActivationDigestNow';

import { OpenFeatureCommandEvent } from './OpenFeatureCommandEvent';

/**
 * An administrator opens a feature to everyone at once, for good, for every beneficiary (the feature-reservations storm); a feature
 * never reserved is opened for good too, and may then never be reserved. Only an administrator may. One open already, a date passed
 * included, is refused, FeatureAlreadyOpen. The result is the feature, open.
 */
export class OpenFeatureCommandHandler extends CommandHandler<OpenFeatureCommandEvent> {
  constructor(
    private readonly activations: IFeatureActivationRepository,
    private readonly features: ReservableFeatures,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A decision asked with an approval (ADR 117) uses it first, for the activation as it is now, and gives it back when refused. */
  override async handle(operation: IOperation<OpenFeatureCommandEvent>): Promise<IOperation<OpenFeatureCommandEvent>> {
    const { feature } = operation.event.payload;
    const at = this.clock();
    return runOnApproval(
      operation,
      this.approvals,
      'OpenFeature',
      { id: feature, arguments: {} },
      () => activationDigestNow(this.activations, feature, at),
      at,
      each => super.handle(each),
    );
  }

  protected async guard(_: OpenFeatureCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { subjectId, role } = context.auth;
    if (!subjectId) return Result.fail(new NotAllowedException('Activations', 'Authentication required'));
    if (role === Role.ADMIN || (await this.administrators.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(new NotAllowedException('Activations', 'Only an administrator opens a feature'));
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: OpenFeatureCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: OpenFeatureCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    // The guard let an administrator through: the caller is one.
    const adminId = context.auth.subjectId!;

    if (!this.features.some(each => each.name === payload.feature)) {
      return Result.fail(new UnknownFeature(payload.feature));
    }
    const decision = { adminId: adminId, at: this.clock() };

    let activation = await this.activations.findByFeature(payload.feature);
    if (activation) {
      const opened = activation.open(decision);
      if (opened.isFailure()) return opened;
    } else {
      activation = FeatureActivation.openNeverReserved(payload.feature, decision);
    }

    const saved = await this.activations.save(activation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(activation, context);
    return Result.ok({
      feature: payload.feature,
      state: 'open',
      until: activation.toSnapshot().until,
      beneficiaries: [],
    });
  }
}
