import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { Role } from '@SharedKernel/Domain';
import { runOnApproval } from '@SharedKernel/Application/Approvals';

import { beneficiaryFromKey } from '@Contexts/Activations/Domain/FeatureActivation/Beneficiary';
import {
  FeatureNotReserved,
  UnknownFeature,
} from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationExceptions';
import { IFeatureActivationRepository } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationRepository';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { IAdministrators } from '@Contexts/Activations/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Activations/Application/Ports/IApprovals';
import { activationDigestNow } from '@Contexts/Activations/Application/Commands/ActivationDigestNow';

import { RemoveFeatureBeneficiaryCommandEvent } from './RemoveFeatureBeneficiaryCommandEvent';

/**
 * An administrator takes a client out of a feature's running reservation, a contract broken (the feature-reservations storm). Only an
 * administrator may. A feature never reserved is refused, FeatureNotReserved; one open, FeatureAlreadyOpen; a beneficiary the
 * reservation does not name, NotABeneficiary. The last one taken out leaves the feature open to nobody until its date. The result is
 * the reservation now.
 */
export class RemoveFeatureBeneficiaryCommandHandler extends CommandHandler<RemoveFeatureBeneficiaryCommandEvent> {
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
  override async handle(
    operation: IOperation<RemoveFeatureBeneficiaryCommandEvent>,
  ): Promise<IOperation<RemoveFeatureBeneficiaryCommandEvent>> {
    const { feature, beneficiary } = operation.event.payload;
    const at = this.clock();
    return runOnApproval(
      operation,
      this.approvals,
      'RemoveFeatureBeneficiary',
      { id: feature, arguments: { beneficiary } },
      () => activationDigestNow(this.activations, feature, at),
      at,
      each => super.handle(each),
    );
  }

  protected async guard(_: RemoveFeatureBeneficiaryCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { subjectId, role } = context.auth;
    if (!subjectId) return Result.fail(new NotAllowedException('Activations', 'Authentication required'));
    if (role === Role.ADMIN || (await this.administrators.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(
      new NotAllowedException('Activations', 'Only an administrator takes a beneficiary out of a reservation'),
    );
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: RemoveFeatureBeneficiaryCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute(
    { payload }: RemoveFeatureBeneficiaryCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    // The guard let an administrator through: the caller is one.
    const adminId = context.auth.subjectId!;

    if (!this.features.some(each => each.name === payload.feature)) {
      return Result.fail(new UnknownFeature(payload.feature));
    }
    const beneficiary = beneficiaryFromKey(payload.beneficiary);
    if (beneficiary.isFailure()) return beneficiary;
    const activation = await this.activations.findByFeature(payload.feature);
    if (!activation) return Result.fail(new FeatureNotReserved(payload.feature));

    const removed = activation.removeBeneficiary(beneficiary.data, { adminId: adminId, at: this.clock() });
    if (removed.isFailure()) return removed;

    const saved = await this.activations.save(activation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(activation, context);
    const { until, beneficiaries } = activation.toSnapshot();
    return Result.ok({ feature: payload.feature, state: 'reserved', until, beneficiaries });
  }
}
