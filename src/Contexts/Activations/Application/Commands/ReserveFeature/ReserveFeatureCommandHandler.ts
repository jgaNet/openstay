import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { Role } from '@SharedKernel/Domain';
import { runOnApproval } from '@SharedKernel/Application/Approvals';

import { FeatureActivation } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivation';
import {
  UnknownBeneficiary,
  UnknownFeature,
} from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationExceptions';
import { IFeatureActivationRepository } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationRepository';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { IAdministrators } from '@Contexts/Activations/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Activations/Application/Ports/IApprovals';
import { IBeneficiaries } from '@Contexts/Activations/Application/Ports/IBeneficiaries';
import { activationDigestNow } from '@Contexts/Activations/Application/Commands/ActivationDigestNow';

import { ReserveFeatureCommandEvent } from './ReserveFeatureCommandEvent';

/**
 * An administrator reserves a feature the code declares reservable (the feature-reservations storm). Only an administrator, which
 * Accounts says, may. A feature the code does not declare is refused, UnknownFeature; one reserved once is refused, open or still
 * reserved; each beneficiary must be an organisation or an account Accounts knows, UnknownBeneficiary otherwise. The end is held to
 * twelve months from the clock's now. The result is the feature and its end.
 */
export class ReserveFeatureCommandHandler extends CommandHandler<ReserveFeatureCommandEvent> {
  constructor(
    private readonly activations: IFeatureActivationRepository,
    private readonly features: ReservableFeatures,
    private readonly administrators: IAdministrators,
    private readonly beneficiaries: IBeneficiaries,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A decision asked with an approval (ADR 117) uses it first, for the activation as it is now, and gives it back when refused. */
  override async handle(
    operation: IOperation<ReserveFeatureCommandEvent>,
  ): Promise<IOperation<ReserveFeatureCommandEvent>> {
    const { feature, beneficiaries, until } = operation.event.payload;
    const at = this.clock();
    return runOnApproval(
      operation,
      this.approvals,
      'ReserveFeature',
      { id: feature, arguments: { beneficiaries, until } },
      () => activationDigestNow(this.activations, feature, at),
      at,
      each => super.handle(each),
    );
  }

  protected async guard(_: ReserveFeatureCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { subjectId, role } = context.auth;
    if (!subjectId) return Result.fail(new NotAllowedException('Activations', 'Authentication required'));
    if (role === Role.ADMIN || (await this.administrators.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(new NotAllowedException('Activations', 'Only an administrator reserves a feature'));
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ReserveFeatureCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: ReserveFeatureCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    // The guard let an administrator through: the caller is one.
    const adminId = context.auth.subjectId!;

    if (!this.features.some(each => each.name === payload.feature)) {
      return Result.fail(new UnknownFeature(payload.feature));
    }
    const decision = { adminId: adminId, at: this.clock() };

    const existing = await this.activations.findByFeature(payload.feature);
    if (existing) return existing.reserve(decision);

    const reserved = FeatureActivation.create({
      feature: payload.feature,
      beneficiaries: payload.beneficiaries,
      until: payload.until,
      ...decision,
    });
    if (reserved.isFailure()) return reserved;
    const activation = reserved.data;

    for (const beneficiary of activation.beneficiaries) {
      if (!(await this.beneficiaries.exists(beneficiary))) return Result.fail(new UnknownBeneficiary(beneficiary));
    }

    const saved = await this.activations.save(activation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(activation, context);
    const { until, beneficiaries } = activation.toSnapshot();
    return Result.ok({ feature: payload.feature, state: 'reserved', until, beneficiaries });
  }
}
